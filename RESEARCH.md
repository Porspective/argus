# How I tested ARGUS

December 21, 2026 UTC · Model 1.0

## The question

If someone had time to inspect only five spots in a satellite image, could I send them to more real changes than a simple RGB comparison would? I also wanted to know how much of the changed area each method would recover.

The first result was close. The trained model found labeled changes near 36 of 50 review locations. RGB found 35. The difference was clearer at pixel level. The model had fewer false positives and found 28,732 more labeled pixels. The strongest counterexample was Valencia. ARGUS scored no hits in five tries.

## Alternatives and acquisition

| Approach | Useful part | Problem for this project |
| --- | --- | --- |
| Swipe viewer | People can immediately check one known site | The visitor still has to find it |
| Absolute RGB difference | Simple, fast and easy to audit | Bright crops, shadows and soil can outrank development |
| Learned comparison of aligned bands | Uses texture, spectral contrast and local context | Needs a geographically separated test and a visible failure case |
| Long time series | Can distinguish persistent shifts from reversals | Sparse records, clouds and bandwidth make this expensive for arbitrary sites |

The [Copernicus Browser](https://documentation.dataspace.copernicus.eu/Applications/Browser.html) is a strong example of viewing and comparing original observations. This app adds ranked locations and an inspectable test. The interface borrows the idea of sparse alignment marks from an [optical focusing screen](https://www.photoethnography.com/ClassicCameras/manuals/Hasselblad500cm.pdf#page=10).

I separated navigation from measurement. The [OpenFreeMap](https://openfreemap.org/) map and [EOX](https://maps.eox.at/) 2025 mosaic help locate a site. A [Photon](https://github.com/komoot/photon) result contributes only the proposed center and zoom. Geocoder responses, names, street labels and basemap tiles are excluded from the model. Local suggestions and coordinate parsing work independently. Search text goes to Photon only on submission. The app caches the last 48 different requests within the tab and spaces out requests to the public service.

For custom scans the site queries [Earth Search](https://github.com/Element84/earth-search) through its v1 STAC interface. I chose the [Collection 1 files](https://github.com/Element84/earth-search/blob/main/docs/collections/sentinel-2-l2a.md) for their consistent processing baseline. [Historical backfill has gaps](https://registry.opendata.aws/sentinel-2-l2a-cogs/). Some 2022 searches yield no common tile. ARGUS stops instead of substituting a date from another year.

The app orders candidates using catalog-level cloud and missing-data percentages. It then reads the actual scene-classification band for the requested square. It considers at most three common tiles, normally up to seven observations per tile and period. A recent check prioritizes the latest passes, then includes two low-cloud candidates. The first candidate reaching the local clear threshold can win. This is a bounded search. It does not establish the clearest image in the archive.

A [Sentinel-2 L2A](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/S2L2A.html) red, green, blue or broad NIR cell covers approximately 10 × 10 m. The scene-classification grid is coarser at 20 m. The app permits classes 4–6 and excludes neighboring cells within a two-cell square radius of invalid observations. At least 65% overlap is needed during selection, and 60% must remain after the final filtering step. Thin clouds and small registration errors can still get through.

Each observation is read on one UTM grid using the asset transform. The app checks TIFF headers and requests the relevant compressed blocks by byte range. The decoder supports the specific little-endian, single-band, Deflate tiles in this collection. Unsupported layouts fail explicitly. The app applies each STAC asset’s scale and offset, quantizes to 0.0025 reflectance per step and clips at 255. Very bright objects can saturate. Display contrast does not enter the model.

The 20.48 km scan can shift its grid center by up to about a quarter of the image width to reduce network traffic. The selected point remains in the window. A 20.48 km square covers 419.43 km² before exclusions. An administrative city boundary can be larger or smaller.

## Model and controls

[OSCD](https://rcdaudt.github.io/oscd/) provides multispectral Sentinel-2 pairs and hand-labeled urban changes. I used the rectified B04, B03, B02, B08 bands and the published split. No OSCD test labels were used to choose the features or thresholds. A test area is a geographic image pair. Some names represent neighboring regions of the same metropolitan area, so the split does not eliminate every form of geographic similarity.

The feature engine corrects the per-band median paired shift, capped at 26 quantization levels. It measures signed and absolute changes, brightness, edge differences, vegetation and water contrasts, and mean signals over 3, 9 and 21 cells. The comparison uses 42 features. The NDVI readout is a regularized approximation using (NIR − red) / (NIR + red + 2) in quantized units, averaged inside the inspection circle. The 2-unit stabilizer reduces numerical problems on very dark pixels.

I sampled up to 35,000 unchanged and 9,500 changed pixels per training area using seed 217. That yielded 576,797 samples. The classifier is a 100-step histogram gradient-boosted ensemble, maximum 14 leaves per tree, maximum depth 6. Training uses the square root of inverse sampling probability. The model does not receive a location name, landmark ID, examples list or GPS coordinates.

The training areas were grouped into five folds by their source order modulo five. Cutoffs maximize pooled F1 on out-of-fold predictions with inverse sampling weights. This produced a model threshold of about 0.4927 and an RGB distance threshold of 55.7674 in 8-bit feature units. These are decision rules. A model score of 0.9 does not mean a 90% chance of construction.

For the location test I averaged each score over a 13 × 13 neighborhood, truncated at image edges. I picked the strongest peak and suppressed locations within 500 m before choosing the next. I used the same five slots per area for both methods. A hit required at least 20 labeled pixels in a 100 m radius around the peak. Two hits can belong to different parts of the same development. No ranking score was converted to a probability.

## Results

| Pixel count | ARGUS | RGB |
| --- | ---: | ---: |
| True positive | 72,392 | 43,660 |
| False positive | 42,447 | 52,868 |
| False negative | 86,685 | 115,417 |
| True negative | 2,876,412 | 2,865,991 |

| Test area | Model F1 | RGB F1 | Model hits | RGB hits |
| --- | ---: | ---: | ---: | ---: |
| Brasília | .472 | .215 | 4 | 4 |
| Montpellier | .777 | .491 | 5 | 5 |
| Norcia | .192 | .099 | 1 | 1 |
| Rio | .426 | .285 | 5 | 5 |
| Saclay West | .225 | .063 | 2 | 1 |
| Valencia | .038 | .028 | 0 | 1 |
| Dubai | .448 | .297 | 5 | 5 |
| Las Vegas | .746 | .612 | 5 | 5 |
| Milan | .341 | .199 | 4 | 3 |
| Chongqing | .348 | .092 | 5 | 5 |
| **Pooled** | **.529** | **.342** | **36** | **35** |

Only 159,077 of 3,077,936 test pixels were labeled changed. Predicting no changes anywhere would get about 94.8% of all pixels right while finding nothing. The relevant numbers are precision, recall and change F1. This is a comparison to one simple baseline. It is not a claim of state-of-the-art performance.

**Transfer risk.** The OSCD pairs are older Level-1C observations. The app uses Level-2A surface reflectance, a local quality mask, an extra near-identical pixel check and a minimum signal for ranked locations. Live review lists can contain fewer than five entries. The app’s patch grouping and descriptive labels are separate from the benchmark. There is no independently measured accuracy for new live queries.

## Temporal check and spatial grouping

The timeline contains individual observations. A missing year stays missing. The evidence panel finds the split in the mean red, green, blue and near-infrared time series that minimizes within-period squared error. Each side needs two valid observations. The split must reduce overall error by at least 52%, and the root mean square difference in band means must reach seven feature units. These are exploratory checks. A coastal change can reflect tides and a field can change color repeatedly.

Largest patches runs a four-neighbor flood fill over thresholded model pixels. The representative pin is the flagged cell nearest the patch centroid. Patches below 50 pixels are hidden from this ranking. Directly connected changes can merge. Unobserved cells can split a project. Neither the full patch nor a 100 m circle is a surveyed building footprint.

I selected the seven example windows for inspection. Within each, ARGUS finds the ranked locations. The initial view centers on the first pick in Grünheide, Norman and West Valley and the third pick in Austin and Hong Kong. Las Vegas opens at a hand-marked counterexample. In Manhattan I also marked [Little Island at Pier 55](https://hudsonriverpark.org/locations/pier-55-little-island/) myself. It opened in 2021. Its mask is challenging because the river also changes reflectance. Neither hand-picked point counts toward the test. The [Brandenburg state record](https://brandenburg.de/cms/detail.php/144608), [Hong Kong Airport Authority announcement](https://www.hongkongairport.com/en/media-centre/press-release/2024/pr_1763), [Tesla locations](https://www.tesla.com/contact) and [Tropicana demolition announcement](https://www.mlb.com/press-release/press-release-tropicana-las-vegas-says-final-farewell-with-historic-implosion-making-way-for-a-s-ballpark) supply context. They do not validate the entire mask.

## Reproduce the test

Use Node with built-in fetch and DecompressionStream, Python 3.12 and a clean working directory. Run from the repository root. The download includes roughly 490 MiB of OSCD imagery plus both label archives. The script verifies checksums. See [terms](NOTICE.md) before downloading.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r pipeline/requirements.txt
node --test tests/core.cjs
python pipeline/check_study.py berlin
# Optional network check against two original observations
python pipeline/check_study.py berlin --remote

mkdir -p work
cd work
OMP_NUM_THREADS=3 OPENBLAS_NUM_THREADS=1 python ../pipeline/learn.py fit --download
python ../pipeline/learn.py evaluate --download
```

The local model and report appear in the working directory. Run the following in that directory to replay the published model separately. Only use the parity check with its matching compiled file.

```sh
mkdir -p published
cp ../docs/model.json published/
cd published
ln -s ../Images.zip Images.zip
ln -s ../Test.zip Test.zip
ARGUS_VERIFY_WASM=1 python ../../pipeline/learn.py evaluate
diff -u ../../docs/benchmark.json benchmark.json
```

The reference implementation and the compiled, overlapping-strip version matched on all 3,077,936 test pixels in the release check. To compile a newly fitted model in a separate development copy, place it at `docs/model.json` and run `python pipeline/compile.py` from the repository root. Regenerate cached results and the report together before distributing a modified model. Exact retraining bytes can depend on software versions, thread scheduling and CPU architecture.

The release model was fitted with [scikit-learn](https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.HistGradientBoostingClassifier.html). The compiler embeds numerical splits and leaves in a small WebAssembly module. It uses the same precision transitions as the reference interpreter. The app processes horizontal bands with eleven context rows beyond either boundary so spatial features remain continuous across seams.

## Release checks

I read both Austin dates independently with Rasterio and compared all four quantized bands plus the resampled quality plane. All 8,028,160 values agreed. I also re-read the Grünheide pair from S3 and reproduced the packed results. A separate reader decoded the exported GeoTIFF as EPSG:32633 with 21,196 flagged cells, 758,400 unflagged cells and 23,220 excluded cells. These are consistency checks on the implementation.

The fresh-query tests included Oklahoma City, a coordinate near Durham, Sydney and Singapore. An additional 20.48 km scan near Oklahoma City selected December 29, 2025 and December 19, 2026. It retained 4,086,901 clear cells. Capture availability changes with the archive. A failed low-overlap search at Tuas was a useful reminder that even a promising example can require a different quarter.

The public deployment also ran an unsaved Tulsa search. April 20, 2019 and April 10, 2025 covered 58.18 km² after quality filtering. The model flagged 19,871 cells. You can [repeat that particular scan](https://porspective.github.io/argus/#study=scan&x=384.00&y=384.00&z=1.000&cut=0.390&mask=1&pins=1&layer=true&rank=model&focus=253%2C666%2C0&years=2019%2C2025&loc=36.15398%2C-95.99277&size=768&q=4&ids=S2A_T14SQF_20190420T171657_L2A%2CS2A_T14SQF_20250410T171713_L2A) by accepting the two image downloads. These are output counts, with no ground truth attached.

I tested a failed first image request by returning HTTP 503 once. The viewer retried and opened the comparison. I also reopened a wide Oklahoma City comparison at 3.5× zoom in its southeast quadrant. The two acquisition IDs, grid origin, 33,742 flagged cells, five ranked positions and viewport center matched the saved scan. That test caught a previous limit that rejected view centers beyond cell 1,024 on the 2,048-cell grid.

I tested a complete map search by submitting “University of Oklahoma.” The selected point came from the geocoder. With a 5.12 km width I got a [pair of Sentinel-2 observations](https://porspective.github.io/argus/#study=scan&x=256.00&y=256.00&z=1.000&cut=0.390&mask=1&pins=1&layer=true&rank=model&focus=495%2C154%2C0&years=2019%2C2025&loc=35.1959878%2C-97.4457083&size=512&q=4&ids=S2A_T14SPE_20190420T171657_L2A%2CS2A_T14SPE_20250410T171713_L2A) on April 20, 2019 and April 10, 2025. There were 259,300 clear cells, of which the model flagged 4,976. This is a functional check. I have no labeled mask for that site. The tile layer used for navigation does not enter these figures.
