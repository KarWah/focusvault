// Encrypted blob storage.
//
// Format v2 ("FVB2"), chunked AES-256-GCM so any byte range can be decrypted without
// touching the rest of the file and without ever writing plaintext to disk:
//
//   header (32 bytes): "FVB2" | ver u8 = 2 | reserved u8[3] | chunkSize u32 | plainSize u64 | nonceBase 8B | reserved 4B
//   chunks:            ciphertext(chunk_i) || tag_i (16B), chunk_i = plaintext[i*chunkSize .. +chunkSize)
//
// Per-blob key = HKDF-SHA256(masterKey, salt = blob name, info = "fv-blob-v2").
// Nonce_i = nonceBase || u32(i). The whole header is the AAD of every chunk, so the size
// (=> chunk count) is authenticated and truncation / reordering / swapping is detected.
//
// Format v1 (legacy): whole-file AES-256-GCM, 16-byte IV + tag stored in the DB. Only read
// during migration to v2.

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { BLOB_DIR } = require('./config');

const MAGIC = Buffer.from('FVB2');
const HEADER_LEN = 32;
const TAG_LEN = 16;
const CHUNK = 256 * 1024;

fs.mkdirSync(BLOB_DIR, { recursive: true });

const blobPath = (name) => path.join(BLOB_DIR, name);
const contentName = (fileId) => `${fileId}.fv2`;
const thumbName = (fileId) => `${fileId}.thumb.fv2`;

function blobKey(masterKey, name) {
  return Buffer.from(crypto.hkdfSync('sha256', masterKey, Buffer.from(name), Buffer.from('fv-blob-v2'), 32));
}

function makeHeader(plainSize, chunkSize = CHUNK) {
  const h = Buffer.alloc(HEADER_LEN);
  MAGIC.copy(h, 0);
  h.writeUInt8(2, 4);
  h.writeUInt32BE(chunkSize, 8);
  h.writeBigUInt64BE(BigInt(plainSize), 12);
  crypto.randomBytes(8).copy(h, 20);
  return h;
}

function parseHeader(h) {
  if (h.length < HEADER_LEN || !h.subarray(0, 4).equals(MAGIC) || h.readUInt8(4) !== 2) {
    throw new Error('Not a FocusVault v2 blob');
  }
  return { chunkSize: h.readUInt32BE(8), plainSize: Number(h.readBigUInt64BE(12)), nonceBase: h.subarray(20, 28) };
}

function nonceFor(nonceBase, index) {
  const n = Buffer.alloc(12);
  nonceBase.copy(n, 0);
  n.writeUInt32BE(index, 8);
  return n;
}

// Streaming writer: feed plaintext with write(buf), finish with end(). Holds at most one chunk.
class BlobWriter {
  constructor(masterKey, name, plainSize) {
    this.name = name;
    this.finalPath = blobPath(name);
    this.tmpPath = `${this.finalPath}.part-${crypto.randomBytes(4).toString('hex')}`;
    this.key = blobKey(masterKey, name);
    this.header = makeHeader(plainSize);
    this.meta = parseHeader(this.header);
    this.buf = Buffer.alloc(this.meta.chunkSize);
    this.fill = 0;
    this.index = 0;
    this.written = 0;
    this.fd = null;
  }
  async open() {
    this.fd = await fsp.open(this.tmpPath, 'w', 0o600);
    await this.fd.write(this.header);
  }
  async _flush() {
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, nonceFor(this.meta.nonceBase, this.index));
    cipher.setAAD(this.header);
    const ct = Buffer.concat([cipher.update(this.buf.subarray(0, this.fill)), cipher.final(), cipher.getAuthTag()]);
    await this.fd.write(ct);
    this.index++;
    this.fill = 0;
  }
  async write(data) {
    let off = 0;
    while (off < data.length) {
      const n = Math.min(this.buf.length - this.fill, data.length - off);
      data.copy(this.buf, this.fill, off, off + n);
      this.fill += n;
      off += n;
      this.written += n;
      if (this.fill === this.buf.length) await this._flush();
    }
  }
  async end() {
    if (this.written !== this.meta.plainSize) {
      throw new Error(`Size changed while encrypting (expected ${this.meta.plainSize}, got ${this.written})`);
    }
    if (this.fill > 0 || this.index === 0) await this._flush(); // empty file => one empty chunk
    await this.fd.sync();
    await this.fd.close();
    this.fd = null;
    await fsp.rename(this.tmpPath, this.finalPath);
  }
  async abort() {
    if (this.fd) await this.fd.close().catch(() => {});
    this.fd = null;
    await fsp.rm(this.tmpPath, { force: true });
  }
}

async function writeFromStream(masterKey, name, plainSize, readable) {
  const w = new BlobWriter(masterKey, name, plainSize);
  await w.open();
  try {
    for await (const chunk of readable) await w.write(chunk);
    await w.end();
  } catch (e) {
    await w.abort();
    throw e;
  }
}

async function writeFromFile(masterKey, name, srcPath) {
  const { size } = await fsp.stat(srcPath);
  return writeFromStream(masterKey, name, size, fs.createReadStream(srcPath, { highWaterMark: CHUNK }));
}

async function writeBuffer(masterKey, name, buf) {
  return writeFromStream(masterKey, name, buf.length, [buf]);
}

async function openBlob(masterKey, name) {
  const fd = await fsp.open(blobPath(name), 'r');
  try {
    const header = Buffer.alloc(HEADER_LEN);
    await fd.read(header, 0, HEADER_LEN, 0);
    return { fd, header, ...parseHeader(header), key: blobKey(masterKey, name) };
  } catch (e) {
    await fd.close();
    throw e;
  }
}

// Async generator of plaintext for bytes [start, end] inclusive.
async function* readRange(masterKey, name, start = 0, end = Infinity) {
  const b = await openBlob(masterKey, name);
  try {
    end = Math.min(end, b.plainSize - 1);
    if (b.plainSize === 0 || start > end) return;
    const stride = b.chunkSize + TAG_LEN;
    const ctBuf = Buffer.alloc(stride);
    for (let i = Math.floor(start / b.chunkSize); i <= Math.floor(end / b.chunkSize); i++) {
      const chunkStart = i * b.chunkSize;
      const plainLen = Math.min(b.chunkSize, b.plainSize - chunkStart);
      const { bytesRead } = await b.fd.read(ctBuf, 0, plainLen + TAG_LEN, HEADER_LEN + i * stride);
      if (bytesRead !== plainLen + TAG_LEN) throw new Error('Blob is truncated');
      const decipher = crypto.createDecipheriv('aes-256-gcm', b.key, nonceFor(b.nonceBase, i));
      decipher.setAAD(b.header);
      decipher.setAuthTag(ctBuf.subarray(plainLen, plainLen + TAG_LEN));
      const plain = Buffer.concat([decipher.update(ctBuf.subarray(0, plainLen)), decipher.final()]);
      const from = Math.max(start - chunkStart, 0);
      const to = Math.min(end - chunkStart + 1, plainLen);
      yield plain.subarray(from, to);
    }
  } finally {
    await b.fd.close();
  }
}

async function readAll(masterKey, name) {
  const parts = [];
  for await (const p of readRange(masterKey, name)) parts.push(Buffer.from(p));
  return Buffer.concat(parts);
}

async function plainSize(masterKey, name) {
  const b = await openBlob(masterKey, name);
  await b.fd.close();
  return b.plainSize;
}

async function remove(name) {
  await fsp.rm(blobPath(name), { force: true });
}

// ---- legacy v1 -> v2 migration ----
// Streams the old file through the GCM decipher into a v2 writer. The v2 blob only replaces
// anything once the old tag has verified, so a corrupt legacy file is never half-migrated.
async function migrateLegacy(masterKey, fileId, legacyMeta, plainSizeHint) {
  const src = blobPath(legacyMeta.path);
  const { size: encSize } = await fsp.stat(src);
  // GCM ciphertext length == plaintext length for v1 files (tag stored separately).
  const size = encSize ?? plainSizeHint;
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, Buffer.from(legacyMeta.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(legacyMeta.authTag, 'hex'));
  const w = new BlobWriter(masterKey, contentName(fileId), size);
  await w.open();
  try {
    for await (const chunk of fs.createReadStream(src, { highWaterMark: CHUNK })) {
      await w.write(decipher.update(chunk));
    }
    const tail = decipher.final(); // throws if the tag doesn't verify
    if (tail.length) await w.write(tail);
    await w.end();
  } catch (e) {
    await w.abort();
    throw e;
  }
  return src;
}

module.exports = {
  CHUNK, contentName, thumbName, blobPath,
  writeFromFile, writeFromStream, writeBuffer, readRange, readAll, plainSize, remove, migrateLegacy,
};
