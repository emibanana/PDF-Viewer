// @vitest-environment node
import { expect, test } from "vitest";
import { fromLatin1, toLatin1 } from "@editor/tools/pdfTextEditor/pdfdoc/bytes";
import { dropUnchangedObjects } from "@editor/tools/pdfTextEditor/pdfdoc/passes/dropUnchangedObjects";
import { RawPdf } from "@editor/tools/pdfTextEditor/pdfdoc/raw";
import {
  appendRevision,
  streamObject,
} from "@editor/tools/pdfTextEditor/pdfdoc/revision";

const HEAD = `%PDF-1.7
1 0 obj
<</Type/Catalog>>
endobj
2 0 obj
<</Subtype/Image/DecodeParms<</K -1/Columns 8>>/Length 4>>
stream
abcd
endstream
endobj
3 0 obj
<</Length 3>>
stream
old
endstream
endobj
`;
const original = fromLatin1(
  `${HEAD}xref\n0 1\n0000000000 65535 f \ntrailer\n<</Root 1 0 R /Info 1 0 R /Size 4>>\nstartxref\n${HEAD.length}\n%%EOF\n`,
);

test("only what changed stays in an appended revision", async () => {
  const saved = appendRevision((await RawPdf.parse(original))!, [
    {
      num: 2,
      body: streamObject(
        "<</DecodeParms <</Columns 8 /K -1>> /Subtype /Image>>",
        fromLatin1("abcd"),
      ),
    },
    { num: 3, body: streamObject("<<>>", fromLatin1("new")) },
  ])!;

  const slim = await dropUnchangedObjects(saved, original);
  const added = toLatin1(slim.subarray(original.length));

  expect(added).not.toContain("2 0 obj");
  expect(added).toContain("3 0 obj");
  expect(added).toContain("/Info 1 0 R");
});
