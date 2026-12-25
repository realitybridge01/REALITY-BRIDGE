export function resolveSpatialEventCursor(requested:unknown,highWater:string|number):string{
 const high=String(highWater);
 if(!/^\d+$/.test(high))throw new Error("spatial_event_cursor_invalid");
 const maximum=BigInt(high);
 if(typeof requested!=="string"||!/^\d+$/.test(requested))return high;
 return BigInt(requested)<=maximum?requested:high;
}

/**
 * Chooses a reconnect cursor without allowing a stale browser cursor to move
 * behind a cursor already confirmed by this authenticated session.
 */
export function resolveSpatialResumeCursor(requested: unknown, acknowledged: unknown, highWater: string | number): string {
 const high=String(highWater);
 if(!/^\d+$/.test(high))throw new Error("spatial_event_cursor_invalid");
 const maximum=BigInt(high);
 const requestedCursor=typeof requested==="string"&&/^\d+$/.test(requested)&&BigInt(requested)<=maximum?BigInt(requested):null;
 const acknowledgedCursor=typeof acknowledged==="string"&&/^\d+$/.test(acknowledged)&&BigInt(acknowledged)<=maximum?BigInt(acknowledged):null;
 if(requestedCursor===null&&acknowledgedCursor===null)return high;
 if(requestedCursor===null)return acknowledgedCursor!.toString();
 if(acknowledgedCursor===null)return requestedCursor.toString();
 return (requestedCursor>acknowledgedCursor?requestedCursor:acknowledgedCursor).toString();
}
