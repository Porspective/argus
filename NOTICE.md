# ARGUS credits

## Satellite observations

Contains modified Copernicus Sentinel data 2019–2026. ARGUS subsets and quantizes the four source bands, carries the scene-classification layer onto the same display grid, applies a common tone curve to each pair and computes change layers. The app and its conclusions are independent. No endorsement is implied.

- [Copernicus Sentinel legal notice](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice)
- [Sentinel-2 Cloud-Optimized GeoTIFFs on AWS](https://registry.opendata.aws/sentinel-2-l2a-cogs/) accessed December 21, 2026 UTC via Element 84 Earth Search, collection `sentinel-2-c1-l2a`.
- [Collection details and known issues](https://github.com/Element84/earth-search/blob/main/docs/collections/sentinel-2-l2a.md). The manifests under `docs/data/*/frames.json` identify every example and contain links to the original assets.
- New scans use the actual years selected in the app. Exports carry the acquisition years or original item identifiers.

## Training and evaluation

The work uses OSCD, including Copernicus Sentinel imagery from 2015–2018. Cite Rodrigo Caye Daudt, Bertrand Le Saux, Alexandre Boulch and Yann Gousseau, [Urban Change Detection for Multispectral Earth Observation Using Convolutional Neural Networks](https://doi.org/10.1109/IGARSS.2018.8518015), IGARSS 2018.

[Original dataset description](https://rcdaudt.github.io/oscd/) · [Mirror and license](https://huggingface.co/datasets/hkristen/oscd) · [Pinned download and checksum reference](https://github.com/microsoft/torchgeo/blob/main/torchgeo/datasets/oscd.py)

The research model was fitted from 42 derived features on four bands. The source scenes and ground-truth masks from OSCD are not redistributed. The model parameters in `docs/model.json`, compiled trees in `docs/trees.wasm`, and associated precomputed model results are offered under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) in keeping with the dataset mirror. Credit the source authors and Porter Robertson, retain the notice and indicate changes. This is a noncommercial portfolio demonstration.

## Places and browser libraries

The local city index uses [GeoNames cities15000](https://download.geonames.org/export/dump/), downloaded December 21, 2026 UTC under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Names, optional ASCII spellings, rounded coordinates, country and US region codes are retained. Entries are sorted by population. No geocoding service receives text typed into the search field.

- Proj4js 2.23.0, including wkt-parser and mgrs. The [vendor directory](docs/vendor/) contains the upstream notices.
- Inter, Space Grotesk and IBM Plex Mono distributed through Fontsource. [Font files and licenses](docs/font/) are included locally.

Original application and training code © 2026 Porter Robertson. The separate data and library licenses above apply to their respective components.
