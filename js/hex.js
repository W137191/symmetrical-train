/* 六角格几何：odd-r（奇数行右移）偏移坐标 + 轴向/立方坐标距离与视线 */
window.NW = window.NW || {};
(function (NW) {
  'use strict';

  var R = NW.CONFIG.HEX_R;
  var W = Math.sqrt(3) * R;      // 六角格宽度
  var OX = 24, OY = 26;          // 海图留白
  var COLS = NW.CONFIG.COLS, ROWS = NW.CONFIG.ROWS;

  // 偶数行 / 奇数行的六个邻格偏移（dcol, drow）
  var DIRS = {
    0: [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]],
    1: [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]
  };

  function parity(n) { return ((n % 2) + 2) % 2; }
  function key(col, row) { return col + ',' + row; }
  function parse(k) {
    var p = String(k).split(',');
    return { col: +p[0], row: +p[1] };
  }
  function inBounds(col, row) {
    return col >= 0 && col < COLS && row >= 0 && row < ROWS;
  }
  function center(col, row) {
    return {
      x: W * (col + 0.5 * parity(row)) + W / 2 + OX,
      y: 1.5 * R * row + R + OY
    };
  }
  function corners(cx, cy) {
    var pts = [];
    for (var i = 0; i < 6; i++) {
      var a = (60 * i - 30) * Math.PI / 180;
      pts.push((cx + R * Math.cos(a)).toFixed(2) + ',' + (cy + R * Math.sin(a)).toFixed(2));
    }
    return pts.join(' ');
  }
  function polygon(col, row) {
    var c = center(col, row);
    return corners(c.x, c.y);
  }

  /* 偏移坐标 → 立方坐标 */
  function toCube(col, row) {
    var x = col - (row - parity(row)) / 2;
    var z = row;
    return { x: x, y: -x - z, z: z };
  }
  function fromCube(x, y, z) {
    return { col: x + (z - parity(z)) / 2, row: z };
  }
  function cubeRound(x, y, z) {
    var rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
    var dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
    if (dx > dy && dx > dz) rx = -ry - rz;
    else if (dy > dz) ry = -rx - rz;
    else rz = -rx - ry;
    return fromCube(rx, ry, rz);
  }

  function dist(a, b) {
    var ca = toCube(a.col, a.row), cb = toCube(b.col, b.row);
    return (Math.abs(ca.x - cb.x) + Math.abs(ca.y - cb.y) + Math.abs(ca.z - cb.z)) / 2;
  }
  function neighbors(col, row) {
    var d = DIRS[parity(row)], out = [];
    for (var i = 0; i < d.length; i++) {
      var c = col + d[i][0], r = row + d[i][1];
      if (inBounds(c, r)) out.push({ col: c, row: r });
    }
    return out;
  }
  /* 从 a 到 b 经过的格子（含端点），用于岛屿视线遮挡判定 */
  function line(a, b) {
    var n = Math.max(1, Math.round(dist(a, b) * 4));
    var ca = toCube(a.col, a.row), cb = toCube(b.col, b.row);
    var out = [], last = '';
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      var h = cubeRound(
        ca.x + (cb.x - ca.x) * t,
        ca.y + (cb.y - ca.y) * t,
        ca.z + (cb.z - ca.z) * t
      );
      var k = key(h.col, h.row);
      if (k !== last && inBounds(h.col, h.row)) { out.push(h); last = k; }
    }
    return out;
  }
  function losBlocked(a, b, landSet) {
    var path = line(a, b);
    for (var i = 1; i < path.length - 1; i++) {
      if (landSet.has(key(path[i].col, path[i].row))) return true;
    }
    return false;
  }
  function allHexes() {
    var out = [];
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) out.push({ col: c, row: r });
    return out;
  }
  function within(origin, radius) {
    return allHexes().filter(function (h) { return dist(origin, h) <= radius; });
  }

  NW.hex = {
    R: R, W: W, COLS: COLS, ROWS: ROWS,
    BOUNDS: { w: 1000, h: 640 },
    key: key, parse: parse, inBounds: inBounds, center: center, corners: corners,
    polygon: polygon, dist: dist, neighbors: neighbors, line: line,
    losBlocked: losBlocked, allHexes: allHexes, within: within,
    toCube: toCube, fromCube: fromCube
  };
})(window.NW);
