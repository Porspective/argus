"""Independent geometry check for the in-browser county lookup.

Uses the original unsimplified cartographic outlines, at random locations
and near county edges. Run after housing.py with the same source cache.
"""

from pathlib import Path
import random
import json
import subprocess
import sys

from shapely.geometry import Point, shape
from shapely import STRtree
import shapefile

random.seed(90)
cache = Path(sys.argv[1])
root = Path(__file__).resolve().parents[1]
boundaries = shapefile.Reader(str(cache / "us.zip"))
regions = []
codes = []
for row in boundaries.iterShapeRecords():
    if row.record.STUSPS in ["AS", "PR", "MP", "VI", "GU"]:
        continue
    regions.append(shape(row.shape.__geo_interface__))
    codes.append(row.record.GEOID)
idx = STRtree(regions)
pts = []
for i in range(12000):
    if i < 7000:
        x = random.uniform(-124.94, -66.01)
        y = random.uniform(24.2, 49.7)
        source = "random"
    else:
        piece = random.choice(regions)
        point = piece.boundary.interpolate(random.random(), normalized=True)
        x = point.x + random.uniform(-0.005, 0.005)
        y = point.y + random.uniform(-0.005, 0.005)
        source = "edge"
    if not -180 < x < 180:
        continue
    hit = idx.query(Point(x, y), predicate="within")
    pts.append([x, y, source, codes[hit[0]] if len(hit) else None])
for code, (x, y) in json.loads((cache / "interior.json").read_text()).items():
    pts.append([x, y, "interior", code])

script = """
const H=require('./docs/housing.js'),index=require('./docs/data/housing/index.json');
const counts={};
const points=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
for(const [lon,lat,key,expected]of points){
 const p={lon,lat},tile=H.key(p);
 const row=H.possible(p)&&index.tiles.includes(tile)?H.locate(require('./docs/data/housing/'+tile+'.json'),p):null;
 const group=counts[key]??={correct:0,wrong:0,edge:0,unavailable:0};
 if(row?.edge)group.edge++;
 else if(!row)group.unavailable++;
 else if(row.fips===expected)group.correct++;
 else {group.wrong++;process.exitCode=1;}
}
console.log(JSON.stringify(counts,null,2));
"""
subprocess.run(["node", "-e", script], cwd=root, input=json.dumps(pts), text=True, check=True)
