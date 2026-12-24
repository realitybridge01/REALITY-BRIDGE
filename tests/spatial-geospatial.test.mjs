import test from "node:test";
import assert from "node:assert/strict";
import {projectWgs84ToLocalMeters,validateLocalPolygon,pointInLocalPolygon} from "../dist/engines/spatial/geospatial.js";
test("projects a point near Ciudad Obregon into local east/north meters",()=>{
 const origin={latitude:27.4936,longitude:-109.9389};
 const same=projectWgs84ToLocalMeters(origin.latitude,origin.longitude,origin.latitude,origin.longitude);
 assert.ok(Math.abs(same.x)<1e-8&&Math.abs(same.y)<1e-8);
 const east=projectWgs84ToLocalMeters(origin.latitude,origin.longitude+0.001,origin.latitude,origin.longitude);
 assert.ok(east.x>90&&east.x<110);
});
test("validates closed local-meter polygon and rejects open rings",()=>{
 const good=validateLocalPolygon({type:"Polygon",coordinates:[[[0,0],[0,100],[100,100],[100,0],[0,0]]]});
 assert.equal(good.valid,true);
 const bad=validateLocalPolygon({type:"Polygon",coordinates:[[[0,0],[0,100],[100,100],[100,0]]]});
 assert.equal(bad.valid,false);
});
test("restricted polygon includes its boundary and interior, excludes exterior",()=>{
 const parsed=validateLocalPolygon({type:"Polygon",coordinates:[[[0,0],[0,100],[100,100],[100,0],[0,0]]]});
 assert.equal(parsed.valid,true);
 if(parsed.valid){
  assert.equal(pointInLocalPolygon({x:50,y:50},parsed.polygon),true);
  assert.equal(pointInLocalPolygon({x:0,y:50},parsed.polygon),true);
  assert.equal(pointInLocalPolygon({x:150,y:50},parsed.polygon),false);
 }
});
test("projection handles antimeridian shortest longitude delta",()=>{
 const p=projectWgs84ToLocalMeters(0,-179.9,0,179.9);
 assert.ok(p.x>20000&&p.x<23000);
});
