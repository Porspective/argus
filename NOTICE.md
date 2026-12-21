# ARGUS credits

## Satellite observations

Contains modified Copernicus Sentinel data 2019–2026. ARGUS subsets and quantizes the four source bands, carries the scene-classification layer onto the same display grid, applies a common tone curve to each pair and computes change layers. The app and its conclusions are independent. No endorsement is implied.

- [Copernicus Sentinel legal notice](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice)
- [Sentinel-2 Cloud-Optimized GeoTIFFs on AWS](https://registry.opendata.aws/sentinel-2-l2a-cogs/) accessed December 21, 2026 UTC via Element 84 Earth Search, collection `sentinel-2-c1-l2a`.
- [Collection details and known issues](https://github.com/Element84/earth-search/blob/main/docs/collections/sentinel-2-l2a.md). The manifests under `docs/data/*/frames.json` identify every example and contain links to the original assets.
- New scans use the actual years selected in the app. Exports carry the acquisition years or original item identifiers.

## Housing context

The [U.S. Census Bureau](https://www.census.gov/construction/bps/) supplies [county building permit statistics](https://www2.census.gov/econ/bps/County/) and [2025 cartographic boundaries](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html). ARGUS groups units, simplifies the boundaries and computes its own comparisons. The Bureau has not endorsed the application. See [input files and revisions](pipeline/housing-inputs.json).

## Training and evaluation

The work uses OSCD, including Copernicus Sentinel imagery from 2015–2018. Cite Rodrigo Caye Daudt, Bertrand Le Saux, Alexandre Boulch and Yann Gousseau, [Urban Change Detection for Multispectral Earth Observation Using Convolutional Neural Networks](https://doi.org/10.1109/IGARSS.2018.8518015), IGARSS 2018.

[Original dataset description](https://rcdaudt.github.io/oscd/) · [Mirror and license](https://huggingface.co/datasets/hkristen/oscd) · [Pinned download and checksum reference](https://github.com/microsoft/torchgeo/blob/main/torchgeo/datasets/oscd.py)

The research model was fitted from 42 derived features on four bands. The source scenes and ground-truth masks from OSCD are not redistributed. The model parameters in `docs/model.json`, compiled trees in `docs/trees.wasm`, and associated precomputed model results are offered under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) in keeping with the dataset mirror. Credit the source authors and Porter Robertson, retain the notice and indicate changes. This is a noncommercial portfolio demonstration.

## Annual growth model and permit checks

10m Annual Land Use Land Cover (9-class) was accessed on December 21, 2026 UTC from [the AWS Open Data Registry](https://registry.opendata.aws/io-lulc/). Credit Impact Observatory, Microsoft and Esri. The maps are derived from Sentinel-2. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) applies to this source. ARGUS uses the 2017 through 2025 files available in the [public bucket](https://docs.impactobservatory.com/tutorials/aws-open-data-exchange/aws-open-data-exchange.html). Some catalog summaries list an earlier end date. Modifications include resampling categorical overview pixels, extracting example areas, compact run lists, grouping into coarser cells and deriving spatial features. The growth ranker and its [evaluation](OUTLOOK.md) are separate from the OSCD detector above.

The optional permit comparison retrieves only grouped statistics from [Austin Issued Construction Permits](https://data.austintexas.gov/d/3syk-w9eu), [Chicago Building Permits](https://data.cityofchicago.org/d/ydr8-5enu) and [Seattle Building Permits](https://data.seattle.gov/d/76t5-zqzr). ARGUS summarizes newly issued building permit records in a selected square. Issuance does not certify that work started or finished. Original data remains with the public portals. No endorsement by a source agency is implied.

## Places and browser libraries

The local city index uses [GeoNames cities500 and cities15000](https://download.geonames.org/export/dump/), downloaded December 21, 2026 UTC under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This extract contains names, selected alternative spellings, rounded coordinates, country and US region codes. It is sorted by population and sharded for fast local suggestions. The smaller city list also supports advanced search. A submitted address, landmark or ambiguous query can request [Photon](https://github.com/komoot/photon), which uses [OpenStreetMap data](https://www.openstreetmap.org/copyright) © OpenStreetMap contributors under ODbL. Coordinate pairs do not go to Photon.

- Street map by [OpenFreeMap](https://openfreemap.org/) using [OpenMapTiles](https://openmaptiles.org/) and OpenStreetMap. The Liberty style in docs/data/streets.json is adapted with custom land, road and water colors. See [OpenFreeMap](docs/vendor/openfreemap-LICENSE.md), [OSM Liberty](docs/vendor/osm-liberty-LICENSE.md) and [OSM Bright](docs/vendor/osm-bright-gl-style-LICENSE.md) for the license terms and design credits.
- Satellite navigation uses [EOX Maps](https://maps.eox.at/), EOxCloudless by [EOX IT Services GmbH](https://eox.at/), containing modified Copernicus Sentinel data 2025. This mosaic is for orientation only. It is served directly from EOX.
- MapLibre GL JS 5.24.2 and Leaflet 1.9.4 are distributed locally under their [BSD licenses](docs/vendor/). Location searches and third-party map requests are independent of model inference.


- Proj4js 2.23.0, including wkt-parser and mgrs. The [vendor directory](docs/vendor/) contains the upstream notices.
- Fraunces, DM Sans, Inter, Space Grotesk and IBM Plex Mono distributed through Fontsource. [Font files and licenses](docs/font/) are included locally.

Original application and training code © 2026 Porter Robertson. The separate data and library licenses above apply to their respective components.
