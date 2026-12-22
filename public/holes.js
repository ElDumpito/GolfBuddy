'use strict';
// The one place that knows which hole is which. Used by the phone (as a script) and by the server.
//
// A card stores its first hole, how many holes it has, and its scores in playing order. Everything
// else (what hole you're on, its par, its yardage, where its green is) is worked out from here, so
// a round can start on any hole: 9 from the 10th is 10–18, and 18 from the 10th is 10–18 then 1–9.
(function (root) {
  // A 9-hole round on a 9-hole course comes back round to 1; everything else counts to 18.
  const wrap = (r) => (r.courseHoles === 9 && r.holes === 9 && r.startHole <= 9 ? 9 : 18);
  const holeAt = (r, i) => ((r.startHole - 1 + i) % wrap(r)) + 1;
  const holesOf = (r) => Array.from({ length: r.holes }, (_, i) => holeAt(r, i));
  const indexOf = (r, hole) => holesOf(r).indexOf(Number(hole));
  // The hole on the ground: on a 9-hole course played twice, card hole 12 is the course's 3rd.
  const groundHole = (r, hole) => (r.courseHoles === 9 && hole > 9 ? hole - 9 : hole);
  function describe(r) {
    if (r.holes === 18) return r.startHole === 1 ? '18 holes' : `18 holes from ${r.startHole}`;
    if (r.courseHoles === 9) return r.startHole === 1 ? '9 holes' : `9 holes from ${r.startHole}`;
    return r.startHole === 1 ? 'Front 9' : r.startHole === 10 ? 'Back 9' : `9 holes from ${r.startHole}`;
  }
  const validStart = (n) => Number.isInteger(Number(n)) && Number(n) >= 1 && Number(n) <= 18;
  const api = { holeAt, holesOf, indexOf, groundHole, describe, validStart };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Holes = api;
})(typeof window !== 'undefined' ? window : globalThis);
