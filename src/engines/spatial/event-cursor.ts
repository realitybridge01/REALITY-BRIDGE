export function resolveSpatialEventCursor(requested:unknown,highWater:string|number):string{
 const high=String(highWater);
 if(!/^\d+$/.test(high))throw new Error("spatial_event_cursor_invalid");
 const maximum=BigInt(high);
 if(typeof requested!=="string"||!/^\d+$/.test(requested))return high;
 return BigInt(requested)<=maximum?requested:high;
}
