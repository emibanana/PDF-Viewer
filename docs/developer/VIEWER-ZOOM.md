# Viewer zoom: the pointer stays pinned

Ctrl/Cmd + wheel (and touchpad pinch) must zoom about the mouse pointer: the page point under the cursor stays under the cursor. This has broken before and is easy to break again, so read this before touching zoom, scroll, the viewport element, page layout or tiling.

## Where it lives

| Piece | File |
| --- | --- |
| Wheel handler, anchor + re-pin | `frontend/src/editor/core/components/viewer/useViewerWheelZoom.ts` (+ `.test.ts`) |
| `zoomBy(factor, center)` on the zoom API | `core/components/viewer/ZoomAPIBridge.tsx`, `core/contexts/viewer/viewerBridges.ts`, `viewerActions.ts` |
| Hook mounted on the viewer root | `core/components/viewer/EmbedPdfViewer.tsx` |
| Viewport and page markers the hook reads | `data-viewer-viewport` (`usePagesPastInset.ts`, set in `LocalEmbedPDF.tsx`), `data-page-index` (`LocalEmbedPDF.tsx`) |

## Why it jumped, and what fixes it

The EmbedPDF zoom plugin computes the new scroll position from its own cached viewport scroll metrics, then applies it with `scrollTo` inside a `requestAnimationFrame`. Two things go wrong:

1. Wheel and pinch events arrive faster than frames. The cached metrics lag the real DOM scroll, so each step is computed from a stale position and the page drifts or jumps.
2. The plugin's scroll lands a frame after React lays the pages out. If the layout is not already at the new size, the browser clamps the scroll.

The hook does four things, and all four are needed:

0. **Glide.** A wheel event only adds to the zoom still owed (capped at about three notches); an animation-frame loop pays it off exponentially (`SMOOTHING_MS`), so a notch eases in instead of snapping. Every frame is a full step of 1-3 below, with the anchor re-measured at the latest pointer position.
1. **`flushSync` the zoom** so the pages are laid out at the new size before the plugin's frame callback runs.
2. **Anchor on the DOM, not on the plugin.** Before zooming, find the `[data-page-index]` element under the pointer (`document.elementsFromPoint`) and record the pointer as a fraction of that page's rect.
3. **Re-pin twice.** Right after the `flushSync`, and again in a `requestAnimationFrame` queued after the plugin's own, scroll the viewport by the difference between where that page fraction now is and where the pointer is. The second pin is what stops the plugin's stale scroll from winning.

A flicked scroll keeps sending wheel events, which pick up Ctrl if it is pressed mid-coast. `stopMomentumOnModifier.ts` (installed by this hook and by the pane's) swallows the rest of that coast, so Ctrl stops the page rather than zooming with the momentum. It keys off the Ctrl key press, which a touchpad pinch does not send.

If the pointer is over a gap between pages there is no anchor and the plugin's own centring applies.

## Invariants (do not break)

- Zoom keeps going through `zoomBy` on the zoom API, never `zoomIn`/`zoomOut`, which anchor on the viewport centre.
- Each page element keeps `data-page-index` and its rect must scale with the zoom level. Wrapping pages in an element that does not resize with them, or removing the attribute, silently disables the pin.
- The scroll container must stay the `data-viewer-viewport` element, and nothing may scroll a different ancestor.
- The viewport keeps `overflow-anchor: none` (`viewerPages.css`). With browser scroll anchoring on, a link or bookmark jump to a far page lands correctly, then Chrome shifts `scrollTop` by a dozen pages as the page window remounts; the TOC link to page 18 ended on page 29.
- Do not add a second wheel handler that calls `preventDefault` or sets scroll on the viewer, and do not add CSS `scroll-behavior: smooth` to the viewport: either one fights the re-pin.
- Tiling (`ViewerTilingLayer.tsx`) must not change page element size. It keeps the previous zoom's tiles until the new ones decode; that is paint only.

## Split view and overlay panes

The second pane of the split view and the overlay view use the same wheel feel through `studio/components/viewer/splitView/usePaneNavigation.ts` (Ctrl+wheel zoom about the pointer, Shift+wheel and middle-mouse pan; pages carry `data-pan-page`). Their zoom lives in `splitViewStore` / `overlayStore`. While the panes are linked, `SplitViewPane.tsx` keeps the viewer and the pane at the same drawn size (`percent` is the same unit as the viewer's `zoomPercent`) and mutes the echo of its own zoom with `markSplitPaneZoomed`. Read the viewer's zoom through `viewerRef`: the zoom context's function identities change every render.

## Checking a change

- `npx vitest run --project core src/editor/core/components/viewer/useViewerWheelZoom.test.ts`
- By hand in `npx tauri dev`: open a multi-page PDF, put the pointer on a distinct word, and Ctrl+wheel in and out quickly, then pinch on a touchpad. The word must stay under the pointer at every step, at fit-width, at 20% (content narrower than the viewport) and at 500%.

## Annotations must stay vector

Annotations draw as SVG from their own geometry. `registerAnnotationTools` (`annotationTools.ts`) sets `useAppearanceStream: false` on every tool; without it the plugin rasterises each annotation's appearance stream with PDFium at every zoom scale, which burns CPU during a zoom glide and leaves markup blurry until the last render lands. Stamps are the exception: `SettledStampRenderer.tsx` re-rasterises only once the zoom has held still for 200 ms. An annotation that matches no tool still falls back to the plugin's bitmap default.

A tool registered after `registerAnnotationTools` must set `useAppearanceStream: false` itself. The studio measurement and cloud tools (`studio/components/viewer/markups/measureTools.ts`, `cloudTools.ts`) do; they once replaced `behavior` without it, and because they also claim foreign takeoff markups (Bluebeam `PolyLineDimension`, `PolygonDimension`, `PolygonCount`), a 277-markup A1 sheet went back to bitmaps: blurry markup and 2.7 to 4 s before the page was sharp after a zoom.

Independently of the tools, the plugin's page layer asks for every annotation's appearance bitmap on each scale change (`getPageAppearances`), whether or not it will draw them. `annotationAppearanceGate.ts`, installed in `LocalEmbedPDF`'s `handleInitialized`, answers that with nothing for a page whose annotations all draw as vectors, and otherwise only once the zoom has held still. Its `annotationNeedsAppearance` mirrors the plugin's own choice; keep them in step after a plugin upgrade.

Performance test: `npx vitest run --project studio src/editor/studio/components/viewer/markups/takeoffZoomPerf.test.ts` drives real PDFium over a synthetic takeoff sheet and fails if a zoom glide rasterises any markup appearance. `VIEWER_PERF_PDF=<path> VITEST_CONSOLE=1` runs the same measurement on a real file and prints per-page numbers.

## Keeping zoom frames cheap

Every glide frame is a synchronous React commit (`flushSync`) plus a forced layout (the re-pin reads the page rect), so anything that re-renders or re-lays out per scale step costs once per frame per mounted page. A page with a few hundred markups holds about 2,200 annotation nodes. What keeps that page at 60 fps:

- **The annotation layer is laid out at the settled zoom.** `ZoomSettledLayer.tsx` passes the plugin's `AnnotationLayer` the scale the zoom last held for 150 ms and stretches it with a CSS transform in between. React still renders the layer each frame (the plugin subscribes to the document state), but nothing in it changes, so there is no DOM write and no relayout. Do not add `will-change` to it: a composited layer would scale a bitmap and blur the vectors mid-glide.
- **No SVG filter runs during a zoom.** The selection glow blurs the markup's whole box; on a building outline at 320% that stalled the GPU for 340 to 550 ms at a time (now 17 to 35 ms). Frame times read from the page do not show it; trace `GPUTask`. `ZoomSettledLayer` sets `data-zooming` while stretched, and `selectionHandleUI.css` then draws the halo as a plain wide line.
- **Unselected annotations mount no selection menu.** The plugin calls `selectionMenu` for every annotation; `AnnotationSelectionMenu` returns nothing unless the annotation is selected.
- **The store hands out one state snapshot per change.** `storeStateCache.ts` (installed in `handleInitialized`) stops `getState()` copying the whole state on every call; the plugin calls it per listener per dispatch and several times per annotation per render.
- **The appearance gate caches its per-page scan** until the page's annotations or the tool list change.

Any new per-page overlay that draws per-annotation geometry should render inside a `ZoomSettledLayer` too.

The PDF text editor's page layer (`ViewerEditLayer.tsx`) follows the same rule with `useSettlingScale`: it holds a text box per line and draws the page with PDFium **on the main thread**, so per-frame layout cost 3 to 4 s of blocked time per 12-notch glide (p90 97 to 139 ms). It is laid out at the settled zoom and stretched in between, and once the zoom stops `PageView` redraws the bitmap in bands (`renderInBands`), yielding between them so the next notch can cancel it. The editor converts screen distances at the scale it is laid out at, so a press or key during the stretch settles it at once; that repaints the text under the pointer, and `pressAgain` replays the press that landed on a removed node.

## Refitting when the pages area changes width

`RefitOnResizeBridge.tsx` answers the viewport plugin's resize event in the same frame (`flushSync`), so a side panel's width animation and the page's fit-width zoom are one movement. Keep it in step rather than debounced: the zoom plugin's own refit waits 150 ms and shows as a second jump. It reacts to the outer width only, because a refit can add or remove the scrollbar, and it holds the document's position at the viewport's top edge.

To measure, build for production and run `node frontend/scripts/perf/zoom-frames.mjs <preview url> <file.pdf> [pageIndex] [toolId]` (a tool id such as `pdfTextEditor` opens that tool first). It reports frame-time percentiles, long tasks and the main thread's top self-time functions for a 12-notch glide in and out. On the 277-markup A1 sheet, p90 went from 67 ms with 35 long tasks per glide to 16.7 ms with none.
