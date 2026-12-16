(function (global) {
  "use strict";

  function toUTM(lat, lon) {
    const a = 6378137;
    const f = 1 / 298.257223563;
    const k0 = 0.9996;
    const e2 = f * (2 - f);
    const ep2 = e2 / (1 - e2);

    const zone = Math.floor((lon + 180) / 6) + 1;
    const lon0 = ((zone - 1) * 6 - 180 + 3) * Math.PI / 180;
    const p = lat * Math.PI / 180;
    const l = lon * Math.PI / 180;

    const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
    const T = Math.tan(p) ** 2;
    const C = ep2 * Math.cos(p) ** 2;
    const A = Math.cos(p) * (l - lon0);

    const M = a * (
      (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * p
      - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * p)
      + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * p)
      - ((35 * e2 ** 3) / 3072) * Math.sin(6 * p)
    );

    const E = k0 * N * (
      A
      + ((1 - T + C) * A ** 3) / 6
      + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120
    ) + 500000;

    let Nn = k0 * (
      M
      + N * Math.tan(p) * (
        (A * A) / 2
        + ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24
        + ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720
      )
    );

    if (lat < 0) Nn += 10000000;

    return {
      E,
      N: Nn,
      zone,
      hemi: lat < 0 ? "S" : "N"
    };
  }

  global.toUTM = toUTM;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = toUTM;
  }
})(typeof window !== "undefined" ? window : globalThis);
