export const distance = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
export const money = (n: number): string => `$${n.toLocaleString("en-US")}`;
export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
/** A race time in seconds as m:ss.t, the way racing games write them. */
export const raceTime = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
/** Green, amber, red. */
export const vital = (n: number): string => (n > 55 ? "#6fd6a0" : n > 25 ? "#f3a23c" : "#ef5a3c");
