# Where might the next patch of development appear?

[Open the Austin forecast](https://porspective.github.io/argus/#map=30.223973,-97.614798&at=austin&growth=512&mode=next) · [Try the Norman replay](https://porspective.github.io/argus/#map=35.241055,-97.479505&at=norman&growth=512&mode=test) · [Inspect the Las Vegas miss](https://porspective.github.io/argus/#map=36.098962,-115.170121&at=vegas&growth=512&mode=test)

I gave each method the same budget. If you could check just a tenth of the eligible cells, which method would have pointed you toward the most new development?

| Method | Mean share of later gains inside the picks | All gain samples pooled |
| --- | ---: | ---: |
| 125 boosted decision trees | **32.4%** | **31.7%** |
| Follow recent development | 26.1% | 25.0% |
| Follow the existing urban edge | 14.0% | 18.3% |

The first column gives each of the [24 held-out areas](docs/growth-test.json) one vote. The second gives each sampled gain one vote. Both measure **capture**, the fraction of mapped gains that fell inside the picks. A result of 32.4% says nothing about the odds of construction at a particular address. The ranked cells still contain a lot of unchanged land.

In Norman, the model put 786 of 2,441 gains inside 282 picks out of 2,811 eligible cells. In Las Vegas, following recent development captured 34.9% and the model captured 24.7%. The model beat recent growth in 19 of 24 areas and both simple alternatives in 18. In Tokyo there were just 23 scored gains. Results on small counts are fragile.

## Try it

- Search a place or drop a pin. Open **AI growth outlook**. Compare the same location at three widths. The square is centered on the pin and can cross city limits.
- Select the compass to compare each sector’s share of recent gains with its share of model signal. The numbered areas are separated clusters worth inspecting. Tap anywhere inside the square to inspect a single cell.
- Switch between living here, running a business and city planning. The suggestions use visible land-cover features. They are rules for choosing what to verify.
- In **History**, play the annual sequence or compare persistent changes between 2017–18 and 2024–25. The line chart uses locations with a valid class in every year. Single-year maps show all mapped built samples for that year.
- **Local test** reruns a retrospective prediction and locates misses. **GeoJSON** exports the pin, the nearby summaries, the local comparison and cell centers with relative ranks. Ranks run from 1 to 100. A rank of 100 means the top band within this square.
- In Austin, Chicago and Seattle you can also compare with new-building permits issued in January through November of 2024, 2025 and 2026. The portal query is optional. Gold dots aggregate 2026 records by 0.004° grid cell. Larger dots indicate more records. A permit can be canceled or left unbuilt. Coverage ends at the issuing jurisdiction, publication can lag and a record need not represent a unique structure.

## What local approvals add

[Open Norman’s county comparison](https://porspective.github.io/argus/#map=35.241055,-97.479505&at=norman&growth=512&mode=next&housing=1). For the first ten months of each year, Cleveland County went from 436 authorized housing units in 2025 to 837 in 2026. Authorizations in buildings with five or more units went from 8 to 227. I’d check which of those projects have actually broken ground before drawing a conclusion about traffic. [2025 Census file](https://www2.census.gov/econ/bps/County/co2510y.txt) · [2026 Census file](https://www2.census.gov/econ/bps/County/co2610y.txt)

[Try a pin just south of Oklahoma City](https://porspective.github.io/argus/#map=35.467560,-97.516430&growth=1024&mode=next&name=Oklahoma%20City&spot=35.353729,-97.579850&housing=1). Clear the selected point, then expand Oklahoma County. A single square can cross a county line. The satellite map always uses the square. The housing totals follow the point inside it. The share button remembers that selection, the intended audience and the open housing comparison.

The [U.S. Census Bureau Building Permits Survey](https://www.census.gov/construction/bps/methodology.html) counts new privately owned housing units authorized in permit-issuing places. A building with 100 apartments can account for 100 units. A permit can expire, and a project can change. None of these figures establish where construction started. The model never receives permit data.

- The [pinned files](pipeline/housing-inputs.json) cover complete calendar years 2023–25 and January through October in each of 2024–26. There are 3,013 county equivalents with all six periods. The viewer skips statewide residual rows and missing comparisons. It adds the unit fields for one, two, three to four, and five or more units per structure. [County layout](https://www.census.gov/construction/bps/sample/cntyasc.pdf)
- The estimates include imputed units for missing reports. The detail lists estimated totals less reported-only totals. I suppress the percentage change when either comparison has fewer than 30 units or imputation exceeds a quarter of either total. These display rules are mine. Reporting and coverage changes can still affect larger counties.
- The browser loads a coarse regional file and tests the selected point against [2025 Census cartographic boundaries](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html). It skips ambiguous calls within roughly 250 m of a simplified edge. The outlines are for context. Legal boundaries need a more precise source. No coordinates go to the Census Bureau at runtime.
- I checked 7,000 randomly placed points and 5,000 near original boundaries. All 5,717 returned assignments matched the original polygons. The lookup withheld 2,556 near edges and returned no coverage for 3,727. The test included points outside the U.S. or over water. Of 3,025 interior probes, 3,012 matched, one was near the simplified edge and 12 lacked a comparison period. These tests cover the geographic join only.
- The optional municipal overlays in Austin, Chicago and Seattle measure something different. They show new-building permit records with usable locations inside the selected square, including nonresidential projects, for January through November. County housing counts and city record counts should never be added together.


## Evidence and geography

[Impact Observatory, Esri and Microsoft](https://registry.opendata.aws/io-lulc/) classify Sentinel-2 imagery each year. ARGUS uses the 2017–2025 TIFFs in the [public source archive](https://docs.impactobservatory.com/tutorials/aws-open-data-exchange/aws-open-data-exchange.html). Built cover includes roads, roofs, paving and similar surfaces. An apparent change can come from a classification error. These labels carry no information about occupancy, prices, legal development rights, household growth or announced projects.

[cover.js](docs/cover.js) maps the square into each source UTM zone, reads small HTTP ranges for the TIFF or BigTIFF directories and intersecting LZW blocks, then samples a categorical overview at about 40 m. The original data is 10 m. The worker never needs the entire global raster. Desktop and phone use the same projection. The available widths are 10.24, 20.48 and 40.96 km at the center, with 20.48 km used for training and testing. Other widths are exploratory. The map can be searched beyond available satellite coverage. Annual sampling needs 80° S to below 84° N and enough usable observations. A failed download or too little comparable land produces an unavailable result or a withheld ranking.

For 14 exact pins at the default scale, the app includes the same samples as portable [JSON](docs/data/outlook/index.json). The files contain one run list per year. Each value is 16 times the run length plus the land-cover code. A round-trip check compares all sample bytes to the downloaded series. Other pins fetch their own regional data. No location is silently substituted for a nearby demo.

I independently checked the JavaScript reads against GDAL through Rasterio. All 204,687 sampled points agreed in the Norman, Sydney and Greenwich checks, including both sides of the Greenwich zone boundary. This checks the decoding and coordinates. The source classification itself can still be wrong.

## Model

[Feature construction](docs/growth.js) is shared by training and the browser. Each ~320 m cell contains 64 samples. Each input consists of an older two-year pair and a newer pair. The target is how much eligible land becomes built in **both** target years. A year separates the last input and first target. A candidate has no built label in the older pair and is mapped as trees, crop, bare or rangeland in each of the newer years. This is a statistical mask. Tree cover and open space can be protected.

A cell needs 56 valid samples, at least eight candidates, and no more than half water or flooded vegetation. Whole sectors are allowed to have no candidates. Sixty features include prior built cover, persistent gains and losses, disagreement, land-cover mix, contact with development, distance to recent growth, and neighborhood statistics over 3×3, 7×7 and 15×15 cells. The scorer uses the fitted rate times the eligible share, capped at that share. Each baseline has the same candidate mask and number of picks. One favors nearby recent gains. The other uses available land and the square root of neighboring built cover.

| Stage | Places | Local inputs | Scored against |
| --- | ---: | --- | --- |
| Fit | 55 | 2017–20 | 2022–23 |
| Choose among four candidate models | 12 | 2019–22 | 2024–25 |
| Held-out geographic test | 24 | 2019–22 | 2024–25 |
| Scenario | User pin | 2022–25 | 2027–28, still unknown |

The [splits](pipeline/outlook-cities.json) use distinct non-overlapping squares for fitting, validation and testing. The selected Poisson model trained on 72,201 cells. A score is counted only when at least 95% of the cell’s eligible points also have valid target observations. The browser’s predictions agreed with the Python estimator to within 0.000000015 on 20,687 validation cells. The [test runner](pipeline/test-outlook.cjs) evaluates the frozen model.

This is a retrospective geographic test. The training targets include 2023 and model selection used later outcomes in different locations. The historical screen uses local inputs through 2022, with a model built later. A user-selected location may overlap training areas. The 24 areas were selected for geographic variety. They were not sampled at random. A performance estimate for those places cannot guarantee results everywhere. The directional summary, pins, guidance and permit check are separate from the capture benchmark.

[Map interpretation](docs/outlook-core.js) compares eight equal-angle sectors inside the inscribed circle, ignoring the central cell radius. A leading sector needs at least 18% of the total and a four-percentage-point lead. These are display rules. Recent movement, model direction and permit direction are evaluated separately. The numbered areas use the full square and are spaced apart. Each shows a neighborhood of up to 5×5 cells. A low-signal square gets no picks. Switching scale, moving the center and checking the aerial view are useful ways to challenge a result.

## Reproduce

Serve the app and run the offline tests as described in the [README](README.md). For a full rebuild, use a clean checkout, Node with native fetch, Python 3.12 and the pinned [Python dependencies](pipeline/requirements.txt). The following rewrites the model and report in that checkout. The cache contains only public raster samples and intermediate predictions.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r pipeline/requirements.txt
CACHE="$(mktemp -d)"
node pipeline/fetch-outlook.cjs "$CACHE"
python pipeline/train-outlook.py "$CACHE" docs/growth-model.json
node pipeline/test-outlook.cjs "$CACHE"
node pipeline/bundle-outlook.cjs "$CACHE"
python pipeline/housing.py "$CACHE/bps"
python pipeline/check-housing.py "$CACHE/bps"
node --test tests/core.cjs tests/outlook.cjs tests/housing.cjs

# Optional independent raster check
python -m pip install rasterio pyproj
python pipeline/check-cover.py "$CACHE"
```

Use a fresh cache for new upstream data. If a source download is incomplete the training bridge fails closed. Source revisions may change results. To recreate the local town suggestions, download [cities500.zip](https://download.geonames.org/export/dump/cities500.zip) and run `python3 pipeline/places.py /path/to/cities500.zip`. See [credits and modifications](NOTICE.md).
