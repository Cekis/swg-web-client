// Compiled datatables, as DataTable::load reads them: FORM DTII with version
// 0000 (integer column types) or 0001 (type format strings), then COLS, TYPE
// and ROWS. Cells hold the column's basic type: int, float or string.
import { iffTree, child } from './terrain/generator.js';

const INT = 0, FLOAT = 1, STRING = 2;
// DataTableColumnType: i, h, b, e and v are ints; f is float; s and p are
// strings. Comment and unknown columns cannot be read, as in the native code.
function basic(format) {
  const t = format[0];
  if ('ihbev'.includes(t)) return INT;
  if (t === 'f') return FLOAT;
  if ('sp'.includes(t)) return STRING;
  throw Error('Unsupported datatable column type ' + format);
}
// load_0000 stores the DataType enum: DT_Int, DT_Float, DT_String, then
// specialisations whose basic types follow the same rules.
const legacy = [INT, FLOAT, STRING, undefined, undefined, INT, INT, INT, STRING, INT];

export class DataTable {
  constructor(bytes) {
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const [root] = iffTree(buffer);
    if (root?.tag !== 'DTII') throw Error('Not a datatable');
    const body = root.kids[0];
    if (!['0000', '0001'].includes(body?.tag)) throw Error('Unsupported datatable ' + body?.tag);
    const cols = child(body, 'COLS').data, type = child(body, 'TYPE').data, rows = child(body, 'ROWS').data;
    let o = 4;
    const n = cols.readInt32LE(0);
    const str = b => { const e = b.indexOf(0, o); if (e < 0) throw Error('Truncated datatable'); const s = b.toString('latin1', o, e); o = e + 1; return s; };
    this.columns = [];
    for (let i = 0; i < n; i++) this.columns.push(str(cols));
    o = 0;
    this.types = [];
    for (let i = 0; i < n; i++) {
      if (body.tag === '0001') this.types.push(basic(str(type)));
      else {
        const t = legacy[type.readInt32LE(o)]; o += 4;
        if (t === undefined) throw Error('Unsupported datatable column type');
        this.types.push(t);
      }
    }
    o = 4;
    const count = rows.readInt32LE(0);
    this.rows = new Array(count);
    for (let r = 0; r < count; r++) {
      const row = new Array(n);
      for (let c = 0; c < n; c++) {
        if (this.types[c] === INT) { row[c] = rows.readInt32LE(o); o += 4; }
        else if (this.types[c] === FLOAT) { row[c] = rows.readFloatLE(o); o += 4; }
        else row[c] = str(rows);
      }
      this.rows[r] = row;
    }
    this.index = new Map(this.columns.map((name, i) => [name, i]));
  }
  column(name) { return this.index.has(name) ? this.index.get(name) : -1; }
  value(name, row) {
    const c = this.column(name);
    if (c < 0) throw Error('Missing datatable column ' + name);
    return this.rows[row][c];
  }
}
