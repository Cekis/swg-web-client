// Offline verification for the optional HD rock materials. No gateway, game
// assets or credentials are needed to run the rest of the client.
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { selectRockSource } from '../lib/rock-orm.js';

const release = '7f1e8f516ecc676cdf575e646a2b7326dd5546e56283e27b3518612cb8320c5f';
const manifests = ['pbr_orm_sidecar_manifest.json', 'pbr_orm_manifest.json',
  'pbr_eye_manifest.json', 'pbr_materials_measured_w11.json'];
const stamp = s => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
const stat = path => lstat(path, { bigint: true });
const hash = data => createHash('sha256').update(data).digest('hex');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

async function inspect(file, expectedLength) {
  const before = await stat(file);
  const valid = expectedLength === undefined
    ? before.size > 0n && before.size <= 16n * 1024n ** 2n
    : before.size === BigInt(expectedLength);
  check(before.isFile() && valid, 'Unexpected input ' + basename(file));
  const fd = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const id = stamp(before);
    check(stamp(await fd.stat({ bigint: true })) === id, 'Input changed while opening');
    let data, sha;
    if (expectedLength === undefined) {
      data = await fd.readFile();
      sha = hash(data);
    } else {
      const digest = createHash('sha256');
      const block = Buffer.allocUnsafe(1024 * 1024);
      let offset = 0;
      while (offset < expectedLength) {
        const { bytesRead } = await fd.read(block, 0, Math.min(block.length, expectedLength - offset), offset);
        check(bytesRead > 0, 'Incomplete read of ' + basename(file));
        digest.update(block.subarray(0, bytesRead));
        offset += bytesRead;
      }
      sha = digest.digest('hex');
    }
    check(stamp(await fd.stat({ bigint: true })) === id && stamp(await stat(file)) === id,
      'Input changed during verification');
    return { data, sha, stamp: id };
  } finally {
    await fd.close();
  }
}

async function main(args) {
  check(args.length === 2, 'Usage: node tools/seal-rock-trees.mjs ARCHIVE_DIRECTORY NEW_PRIVATE_RECEIPT');
  const root = await realpath(args[0]);
  const output = resolve(args[1]);
  const parent = await realpath(dirname(output));
  const rel = relative(root, join(parent, basename(output)));
  check(parent === dirname(output) && (isAbsolute(rel) || rel.startsWith('..' + sep)),
    'Use a separate, existing directory for the private receipt');
  check(await stat(output).then(() => false, err => err.code === 'ENOENT'),
    'Choose a new receipt path. Existing files are never replaced.');

  const inventory = [];
  let pack;
  for (const name of manifests) {
    const { sha, data } = await inspect(join(root, name));
    inventory.push([name, sha]);
    if (name === manifests[0]) pack = JSON.parse(data);
  }
  check(Array.isArray(pack?.shards) && pack.shards.length === 10, 'Expected ten archives');
  for (const s of pack.shards) inventory.push([s.filename, s.sha256]);
  check(hash(inventory.map(([name, sha]) => sha + '  ' + name + '\n').join('')) === release,
    'Unrecognized HD archive set');

  const files = {};
  for (const [index, shard] of pack.shards.entries()) {
    const name = 'akilleez_hd_pbr_orm_' + String(index + 1).padStart(2, '0') + '.tre';
    check(shard.filename === name && shard.verify_tre.ok, 'Unexpected archive order');
    const { stamp, sha } = await inspect(join(root, name), shard.bytes);
    check(sha === shard.sha256, 'Digest mismatch in ' + name);
    files[name] = { stamp, sha };
    console.log('Verified', name);
  }
  for (const [name, entry] of Object.entries(files))
    check(stamp(await stat(join(root, name))) === entry.stamp, 'Archive changed during verification');
  const file = await open(output, 'wx', 0o600);
  try {
    await file.writeFile(JSON.stringify({ version: 1, root, files }, null, 2));
    await file.sync();
    await file.chmod(0o400);
  } finally {
    await file.close();
  }
  // Exercise the same reader used by the gateway, including its member hashes.
  const read = selectRockSource({ SWG_HD_ROCK_ORM_TRE_ROOT: root, SWG_HD_ROCK_ORM_TRE_SEAL: output });
  for (const id of ['lg', 'm', 'm_a1', 'sm'])
    check(read('w4_rock_endr_mossyrock_' + id + '_l0')?.length === 5592560,
      'The reader rejected the receipt. Keep this set disabled and check archive identity.');
  console.log('Verified all four rock materials. Keep the receipt private.');
}

main(process.argv.slice(2)).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
