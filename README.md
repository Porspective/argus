# ARGUS • Satellite change detector

[Open the live app](https://porspective.github.io/argus/) · [Run the benchmark](RESEARCH.md#reproduce-the-test) · [See the ten test areas](docs/benchmark.json)

I wanted to know where to look first if I had two satellite images of the same city, six years apart.

![The same stretch of Grünheide, Germany in 2019 and 2025, with model detections outlined on the second image. Contains modified Copernicus Sentinel data 2019, 2025.](docs/preview.jpg)

**Drag the divider over the trees.** The model’s first pick in this part of Grünheide lands on the factory site. Play the timeline, then open Evidence at pin 01. The vegetation index in that 100 m circle dropped from about 0.73 to 0.01. The [state’s construction record](https://brandenburg.de/cms/detail.php/144608) explains what happened there. The model only saw pixels.

## Try to break it

- [Hong Kong](https://porspective.github.io/argus/#hk) shows water giving way to a runway and reclaimed land.
- [Austin](https://porspective.github.io/argus/#austin) shows how a roof and nearby exposed soil can both attract the model.
- [Norman](https://porspective.github.io/argus/#norman) lets you check changes in Oklahoma using infrared and the yearly captures.
- [Las Vegas](https://porspective.github.io/argus/#vegas) opens at a demolition site that missed the top five. The opening pin is manual.
- [West Valley](https://porspective.github.io/argus/#phoenix) shows a farm field losing its green cover and turning green again. A real surface change can have a very ordinary explanation.

Choose **New scan** to try a different place. Search a city, or paste latitude and longitude. Select two years and a quarter. Run a recent check to compare this quarter with last year. A wider scan covers up to 20.48 km on each side. Large areas use more memory and can take a minute or more. You can cancel without losing your last scan.

## What the program does

1. Search [Earth Search](https://github.com/Element84/earth-search) for Sentinel-2 Collection 1 images on the same projected grid. Check the local quality band before fetching the larger files.
2. Read only the needed blocks from cloud-optimized GeoTIFFs on AWS. Convert digital numbers to reflectance using the metadata on each band.
3. Compare red, green, blue and near-infrared at several scales. A 100-tree classifier scores cells in a browser worker. The same code runs in Node for reproducible tests.
4. Rank concentrations of change, show the largest connected patches, or switch to plain RGB difference. Check any point against the original observations. Each example has cached results and an option to rerun the model.
5. Export a side-by-side PNG, review points and bounds as GeoJSON, or a georeferenced 10 m mask as GeoTIFF. A shared comparison preserves the selected pair, location, zoom, layers and divider. Saved areas stay in this browser. Checks run on demand.

## Held-out test

I trained the model using the [Onera Satellite Change Detection dataset](https://rcdaudt.github.io/oscd/). I used the published split of 14 training areas and 10 test areas. The test contains 3,077,936 pixels.

| Test metric | ARGUS | RGB distance |
| --- | ---: | ---: |
| Precision on changed pixels | 63.0% | 45.2% |
| Recall on changed pixels | 45.5% | 27.4% |
| Change F1 | 0.529 | 0.342 |
| Review locations with labeled change | 36 / 50 | 35 / 50 |

The clearest gain was outlining changed pixels. The difference at five review spots per area was only one hit. Both methods missed changes. In Valencia the model missed all five review spots.

**Use this for finding places to investigate.** It misses small changes and can flag shadows, new crops, water levels or bare soil. A single cell covers about 100 m². The test uses different image processing from live queries. These measurements do not establish accuracy in a new city, identify a structure or date an event. Read the [test design, failures and data sources](RESEARCH.md).

## Run locally

The site is static. Serve the public directory over HTTP so workers and local data requests work.

```sh
python3 -m http.server 8020 --bind 127.0.0.1 --directory docs
# Open http://127.0.0.1:8020/
node --test tests/core.cjs
```

For an optional browser check, keep that server running. In a second terminal at the repository root, run the following. The script uses a clean browser, checks six locations, exercises the controls and exported formats, and writes captures to a temporary directory. Phone layouts and touch inputs are emulated. It also starts and cancels a real search.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node tests/browser.cjs
# To use an installed Chrome browser instead, run CHANNEL=chrome node tests/browser.cjs
```

The included studies use local files. New scans need access to Earth Search and public S3. Their requests include the requested coordinates or scene identifiers. The location lookup runs locally. No login, API key or paid service is required. Use a current browser with WebAssembly, workers, Fetch and DecompressionStream support. JavaScript inference is available when WebAssembly is disabled.

| File | Responsibility |
| --- | --- |
| [earth.js](docs/earth.js) | STAC, UTM grids, bounded TIFF range reads, reflectance scaling and local quality checks |
| [engine.js](docs/engine.js) | 42 features, tree interpreter and ranked search |
| [analyze.js](docs/analyze.js) | Masking, overlapping strips and WebAssembly inference |
| [field.js](docs/field.js) | Vegetation and water readings, patches, temporal split, image display |
| [worker.js](docs/worker.js) | Custom scans, cancellation by worker termination and repeat analyses |
| [export.js](docs/export.js) | GeoTIFF, GeoJSON, image and share actions |
| [pipeline](pipeline/) | Training, benchmark, compiler and source replay |

## Credits and reuse

Contains modified Copernicus Sentinel data 2019–2026. The six examples contain 45 real acquisitions. Training and evaluation use OSCD, with imagery from 2015–2018. City lookup is derived from [GeoNames](https://www.geonames.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The research model and compiled tree weights are shared under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Original code, model weights, upstream imagery, city data and libraries have different terms. See [credits and terms](NOTICE.md).

Built by Porter Robertson.
