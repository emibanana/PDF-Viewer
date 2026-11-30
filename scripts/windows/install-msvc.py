r"""Installs the MSVC x64 toolchain and Windows SDK into a user folder, no admin needed.

Usage: python install-msvc.py <target-dir>   (convention: %USERPROFILE%\tools\msvc)

Downloads only from Microsoft's VS 2022 channel manifest, verifies each payload's
SHA-256, extracts the VSIX/MSI packages and writes <target-dir>\setup_x64.bat, which
dev-env.ps1 imports. Safe to rerun: already-extracted files are skipped.
"""
import hashlib, json, os, re, shutil, subprocess, sys, urllib.request, urllib.parse, zipfile
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.abspath(sys.argv[1])
DL = os.path.join(ROOT, "_downloads")
os.makedirs(DL, exist_ok=True)


def get(url):
    with urllib.request.urlopen(url) as r:
        return r.read()


def fetch(payload):
    name = os.path.basename(payload["fileName"].replace("\\", "/"))
    dest = os.path.join(DL, name)
    sha = payload.get("sha256", "").lower()
    if os.path.exists(dest) and (not sha or hashlib.sha256(open(dest, "rb").read()).hexdigest() == sha):
        return dest
    data = get(payload["url"])
    if sha and hashlib.sha256(data).hexdigest() != sha:
        raise RuntimeError(f"sha256 mismatch for {name}")
    with open(dest, "wb") as f:
        f.write(data)
    print("downloaded", name, len(data) // 1024, "KB", flush=True)
    return dest


channel = json.loads(get("https://aka.ms/vs/17/release/channel").decode("utf-8-sig"))
vs_item = next(i for i in channel["channelItems"] if i["id"] == "Microsoft.VisualStudio.Manifests.VisualStudio")
manifest = json.loads(get(vs_item["payloads"][0]["url"]).decode("utf-8-sig"))
pkgs = {}
for p in manifest["packages"]:
    pkgs.setdefault(p["id"].lower(), []).append(p)


def payloads_of(pid):
    out = []
    for p in pkgs.get(pid.lower(), []):
        if p.get("language", "neutral").lower() in ("neutral", "en-us"):
            out += p.get("payloads", [])
    if not out:
        raise RuntimeError(f"no payloads for {pid}")
    return out


msvc_vers = sorted(
    (tuple(int(x) for x in m.group(1).split(".")), m.group(1))
    for m in (re.match(r"^microsoft\.vc\.(\d+\.\d+\.\d+\.\d+)\.tools\.hostx64\.targetx64\.base$", k) for k in pkgs)
    if m
)
msvc = msvc_vers[-1][1]
sdk_builds = sorted(
    (int(m.group(2)), m.group(1))
    for m in (re.match(r"^win(10|11)sdk_10\.0\.(\d+)$", k) for k in pkgs)
    if m
)
sdk_build, sdk_gen = sdk_builds[-1]
print("MSVC package version", msvc, "| Windows SDK build", sdk_build, flush=True)

vsix_ids = [
    f"microsoft.vc.{msvc}.tools.hostx64.targetx64.base",
    f"microsoft.vc.{msvc}.tools.hostx64.targetx64.res.base",
    f"microsoft.vc.{msvc}.crt.headers.base",
    f"microsoft.vc.{msvc}.crt.x64.desktop.base",
    f"microsoft.vc.{msvc}.crt.x64.store.base",
]
vsix_payloads = [pl for pid in vsix_ids if pid in pkgs for pl in payloads_of(pid) if pl["fileName"].lower().endswith(".vsix")]
with ThreadPoolExecutor(6) as ex:
    vsix_files = list(ex.map(fetch, vsix_payloads))
for vf in vsix_files:
    with zipfile.ZipFile(vf) as z:
        for info in z.infolist():
            n = urllib.parse.unquote(info.filename)
            if not n.startswith("Contents/") or n.endswith("/"):
                continue
            out = os.path.join(ROOT, n[len("Contents/"):])
            if os.path.exists(out) and os.path.getsize(out) == info.file_size:
                continue
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with z.open(info) as src, open(out, "wb") as dst:
                shutil.copyfileobj(src, dst)
    print("extracted", os.path.basename(vf), flush=True)

sdk_pl = payloads_of(f"Win{sdk_gen}SDK_10.0.{sdk_build}")
wanted = re.compile(
    r"Installers[\\/](Windows SDK Desktop (Headers|Libs|Tools) x64-x86_en-us\.msi"
    r"|Windows SDK for Windows Store Apps (Tools|Headers|Libs)-x86_en-us\.msi"
    r"|Windows SDK Desktop Headers x86-x86_en-us\.msi"
    r"|Windows SDK OnecoreUap Headers (x86|x64)-x86_en-us\.msi"
    r"|Windows SDK for Windows Store Apps Headers OnecoreUap-x86_en-us\.msi"
    r"|Universal CRT Headers Libraries and Sources-x86_en-us\.msi)$"
)
msis = [pl for pl in sdk_pl if wanted.search(pl["fileName"])]
if len(msis) < 6:
    print("WARN: only matched", [m["fileName"] for m in msis])
by_name = {os.path.basename(pl["fileName"].replace("\\", "/")): pl for pl in sdk_pl}
needed = {os.path.basename(m["fileName"].replace("\\", "/")): m for m in msis}
for m in msis:
    p = fetch(m)
    for cab in set(re.findall(rb"[0-9a-f]{32}\.cab", open(p, "rb").read())):
        c = cab.decode()
        if c in by_name:
            needed[c] = by_name[c]
with ThreadPoolExecutor(6) as ex:
    list(ex.map(fetch, needed.values()))
for m in msis:
    p = os.path.join(DL, os.path.basename(m["fileName"].replace("\\", "/")))
    r = subprocess.run(f'msiexec /a "{p}" /quiet /qn TARGETDIR="{ROOT}"', shell=True)
    print("msiexec", os.path.basename(p), "exit", r.returncode, flush=True)
    if r.returncode != 0:
        sys.exit(f"msiexec failed for {p}")

for leftover in os.listdir(ROOT):
    if leftover.lower().endswith(".msi"):
        os.remove(os.path.join(ROOT, leftover))
shutil.rmtree(DL, ignore_errors=True)
msvc_full = sorted(os.listdir(os.path.join(ROOT, "VC", "Tools", "MSVC")))[-1]
sdk_full = f"10.0.{sdk_build}.0"
vc = f"%~dp0VC/Tools/MSVC/{msvc_full}"
kit = "%~dp0Windows Kits/10"
sdk_inc = [f"{kit}/Include/{sdk_full}/{d}" for d in ("ucrt", "shared", "um", "winrt", "cppwinrt")]
lines = [
    "@echo off",
    "set VSCMD_ARG_HOST_ARCH=x64",
    "set VSCMD_ARG_TGT_ARCH=x64",
    f"set VCToolsVersion={msvc_full}",
    f"set WindowsSDKVersion={sdk_full}/",
    "set VCINSTALLDIR=%~dp0VC/",
    f"set VCToolsInstallDir={vc}/",
    f"set WindowsSdkBinPath={kit}/bin/",
    f"set PATH={vc}/bin/Hostx64/x64;{kit}/bin/{sdk_full}/x64;{kit}/bin/{sdk_full}/x64/ucrt;%PATH%",
    "set INCLUDE=" + ";".join([f"{vc}/include"] + sdk_inc),
    f"set LIB={vc}/lib/x64;{kit}/Lib/{sdk_full}/ucrt/x64;{kit}/Lib/{sdk_full}/um/x64",
]
bat = chr(13) + chr(10)
with open(os.path.join(ROOT, "setup_x64.bat"), "w", newline="") as f:
    f.write(bat.join(lines).replace("/", chr(92)) + bat)
print("DONE", flush=True)
