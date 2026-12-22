/* 六角格几何：odd-r 偏移坐标、六向航向、相对射界、视线 */
window.IB = window.IB || {};
(function (IB) {
  'use strict';

  var COLS = 16, ROWS = 10, HEX_R = 32;
  var W = Math.sqrt(3) * HEX_R;      // 横向格距
  var V = HEX_R * 1.5;               // 纵向行距
  var BOUNDS = { w: 980, h: 570 };

  // 方向 0..5：东 / 东北 / 西北 / 西 / 西南 / 东南（奇数行右移）
  var DIRS = {
    0: [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]],
    1: [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]
  };
  var DIR_NAME = ['东', '东北', '西北', '西', '西南', '东南'];
  var DIR_ARROW = ['→', '↗', '↖', '←', '↙', '↘'];
  // 算子整体旋转角（屏幕 y 轴向下）：舰艏朝右为 0°，按六向航向取 -60° 档
  var DIR_ANGLE = [0, -60, -120, 180, 120, 60];

  function key(col, row) { return col + ',' + row; }
  function parse(k) {
    var p = String(k).split(',');
    return { col: Number(p[0]), row: Number(p[1]) };
  }
  function inBounds(col, row) { return col >= 0 && col < COLS && row >= 0 && row < ROWS; }
  function center(col, row) {
    return {
      x: 30 + W * (col + (row & 1 ? 0.5 : 0)) + W / 2,
      y: 28 + V * row + HEX_R
    };
  }
  function polygon(col, row) {
    var c = center(col, row), pts = [];
    for (var i = 0; i < 6; i++) {
      var a = Math.PI / 180 * (60 * i - 90);
      pts.push((c.x + HEX_R * Math.cos(a)).toFixed(1) + ',' + (c.y + HEX_R * Math.sin(a)).toFixed(1));
    }
    return pts.join(' ');
  }
  function allHexes() {
    var out = [];
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) out.push({ col: c, row: r });
    return out;
  }
  function neighbors(col, row) {
    var d = DIRS[row & 1];
    return d.map(function (v, i) {
      return { col: col + v[0], row: row + v[1], dir: i };
    }).filter(function (n) { return inBounds(n.col, n.row); });
  }
  function step(col, row, dir) {
    var d = DIRS[row & 1][((dir % 6) + 6) % 6];
    return { col: col + d[0], row: row + d[1] };
  }
  function toAxial(col, row) { return { q: col - (row - (row & 1)) / 2, r: row }; }
  function dist(a, b) {
    var x = toAxial(a.col, a.row), y = toAxial(b.col, b.row);
    var dq = x.q - y.q, dr = x.r - y.r;
    return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
  }
  function within(c, radius) {
    return allHexes().filter(function (h) { return dist(c, h) <= radius; });
  }
  // 目标所在的绝对方向（0..5）；用于航向规划与射界
  function dirTo(a, b) {
    if (a.col === b.col && a.row === b.row) return -1;
    var best = 0, bd = 1e9;
    neighbors(a.col, a.row).forEach(function (n) {
      var d = dist(n, b);
      if (d < bd) { bd = d; best = n.dir; }
    });
    return best;
  }
  // 相对舰艏的方向：0 正前、1/2 右舷、3 正后、4/5 左舷
  function relDir(a, b, heading) {
    var d = dirTo(a, b);
    return d < 0 ? 0 : ((d - heading) % 6 + 6) % 6;
  }
  function turnHeading(heading, delta) { return ((heading + delta) % 6 + 6) % 6; }
  function headingDiff(a, b) {
    var d = Math.abs(((a - b) % 6 + 6) % 6);
    return Math.min(d, 6 - d); // 0..3 个 60° 档
  }
  function cubeRound(x, y, z) {
    var rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
    var dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
    if (dx > dy && dx > dz) rx = -ry - rz;
    else if (dy > dz) ry = -rx - rz;
    else rz = -rx - ry;
    return { x: rx, y: ry, z: rz };
  }
  function line(a, b) {
    var ac = toAxial(a.col, a.row), bc = toAxial(b.col, b.row);
    var ax = ac.q, az = ac.r, ay = -ax - az;
    var bx = bc.q, bz = bc.r, by = -bx - bz;
    var n = dist(a, b);
    if (!n) return [{ col: a.col, row: a.row }];
    var out = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      var c = cubeRound(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
      out.push({ col: c.x + (c.z - (c.z & 1)) / 2, row: c.z });
    }
    return out;
  }
  function losBlocked(a, b, landSet) {
    var p = line(a, b);
    for (var i = 1; i < p.length - 1; i++) {
      if (landSet.has(key(p[i].col, p[i].row))) return true;
    }
    return false;
  }
  // 六角格六个顶点，角度序列与 polygon() 一致
  function corners(col, row) {
    var c = center(col, row), out = [], i, a;
    for (i = 0; i < 6; i++) {
      a = Math.PI / 180 * (60 * i - 90);
      out.push({
        x: Math.round((c.x + HEX_R * Math.cos(a)) * 100) / 100,
        y: Math.round((c.y + HEX_R * Math.sin(a)) * 100) / 100
      });
    }
    return out;
  }
  // 原版地图的岛屿是「剪下来的独立纸片」：把陆地格集合合并成一片不规则海岸轮廓。
  // 去掉被相邻两格共用的内部边，只留外边界，再串成闭合环；返回 SVG path 的 d 数组。
  function landOutline(keys) {
    var edges = {}, segs = [], out = [], i, j, cs, a, b, ek, t, found;
    function pk(p) { return p.x + ',' + p.y; }
    (keys || []).forEach(function (k) {
      var h = parse(k);
      cs = corners(h.col, h.row);
      for (i = 0; i < 6; i++) {
        a = cs[i]; b = cs[(i + 1) % 6];
        ek = [pk(a), pk(b)].sort().join('|');
        if (edges[ek]) edges[ek].n++;
        else edges[ek] = { a: a, b: b, n: 1, used: false };
      }
    });
    Object.keys(edges).forEach(function (k) {
      if (edges[k].n === 1) segs.push(edges[k]);
    });
    function walk(first) {
      var start = first.a, cur = first.b, k, d;
      first.used = true;
      d = 'M' + start.x + ' ' + start.y + ' L' + cur.x + ' ' + cur.y;
      for (k = 0; k < 400 && pk(cur) !== pk(start); k++) {
        found = null;
        for (j = 0; j < segs.length; j++) {
          t = segs[j];
          if (t.used) continue;
          if (pk(t.a) === pk(cur)) { cur = t.b; found = t; break; }
          if (pk(t.b) === pk(cur)) { cur = t.a; found = t; break; }
        }
        if (!found) break;
        found.used = true;
        d += ' L' + cur.x + ' ' + cur.y;
      }
      return d + ' Z';
    }
    for (i = 0; i < segs.length; i++) if (!segs[i].used) out.push(walk(segs[i]));
    return out;
  }

  IB.hex = {
    COLS: COLS, ROWS: ROWS, HEX_R: HEX_R, W: W, V: V, BOUNDS: BOUNDS,
    DIR_NAME: DIR_NAME, DIR_ARROW: DIR_ARROW, DIR_ANGLE: DIR_ANGLE,
    key: key, parse: parse, inBounds: inBounds, center: center, polygon: polygon,
    allHexes: allHexes, neighbors: neighbors, step: step, dist: dist, within: within,
    dirTo: dirTo, relDir: relDir, turnHeading: turnHeading, headingDiff: headingDiff,
    line: line, losBlocked: losBlocked, corners: corners, landOutline: landOutline
  };
})(window.IB);
