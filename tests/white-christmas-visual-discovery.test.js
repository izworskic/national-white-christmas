const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const page = readFileSync(path.join(root, "public/white-christmas-michigan/index.html"), "utf8");
const catalog = JSON.parse(readFileSync(path.join(root, "config/visual-discovery.json"), "utf8"));
const entry = catalog.entries.find(item => item.id === "white-christmas-michigan");
const socialUrl = "https://chrisizworski.com/white-christmas-michigan/assets/visual-discovery/white-christmas-michigan-social.jpg";
const discoverUrl = "https://chrisizworski.com/white-christmas-michigan/assets/visual-discovery/white-christmas-michigan-discover.jpg";
const assetPage = "https://npgallery.nps.gov/AssetDetail/86b968b0-d89b-4300-ae16-7352f572db0d";

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function jpegDimensions(bytes) {
  assert.equal(bytes[0], 0xff, "JPEG SOI marker");
  assert.equal(bytes[1], 0xd8, "JPEG SOI marker");
  const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = bytes.readUInt16BE(offset);
    if (sof.has(marker)) {
      return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)];
    }
    offset += length;
  }
  throw new Error("JPEG dimensions not found");
}

function webpDimensions(bytes) {
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8 ") {
    return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  }
  if (chunk === "VP8X") {
    return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
  }
  if (chunk === "VP8L") {
    const b0 = bytes[21], b1 = bytes[22], b2 = bytes[23], b3 = bytes[24];
    return [1 + (((b1 & 0x3f) << 8) | b0), 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))];
  }
  throw new Error("Unsupported WebP chunk " + chunk);
}

function jsonLd() {
  const match = page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, "JSON-LD block exists");
  return JSON.parse(match[1]);
}

test("White Christmas canonical and social metadata use the 1200x630 social derivative", () => {
  assert.ok(page.includes('<link rel="canonical" href="https://chrisizworski.com/white-christmas-michigan/">'));
  assert.equal((page.match(/<meta property="og:image" content=/g) || []).length, 1);
  assert.equal((page.match(/<meta name="twitter:image" content=/g) || []).length, 1);
  assert.ok(page.includes('<meta property="og:image" content="' + socialUrl + '">'));
  assert.ok(page.includes('<meta property="og:image:width" content="1200">'));
  assert.ok(page.includes('<meta property="og:image:height" content="630">'));
  assert.ok(page.includes('<meta property="og:image:type" content="image/jpeg">'));
  assert.ok(page.includes('<meta property="og:image:alt" content="Grand Sable Dunes rise from the snow- and ice-covered beach at Pictured Rocks National Lakeshore, Michigan. Historical NPS photograph from February 17, 2018; not current conditions.">'));
  assert.ok(page.includes('<meta name="twitter:card" content="summary_large_image">'));
  assert.ok(page.includes('<meta name="twitter:image" content="' + socialUrl + '">'));
  assert.ok(page.includes('<meta name="twitter:image:alt" content="Grand Sable Dunes rise from the snow- and ice-covered beach at Pictured Rocks National Lakeshore, Michigan. Historical NPS photograph from February 17, 2018; not current conditions.">'));
  assert.ok(page.includes('name="robots" content="index,follow,max-image-preview:large"'));
});

test("JSON-LD binds the Discover derivative to an ImageObject and preserves Chris identity", () => {
  const graph = jsonLd()["@graph"];
  const person = graph.find(item => item["@type"] === "Person");
  const webPage = graph.find(item => item["@type"] === "WebPage");
  const image = graph.find(item => item["@type"] === "ImageObject");
  assert.equal(person["@id"], "https://chrisizworski.com/#person");
  assert.equal(person.name, "Chris Izworski");
  assert.equal(webPage.author["@id"], person["@id"]);
  assert.equal(webPage.publisher["@id"], person["@id"]);
  assert.equal(webPage.dateModified, "2026-12-11");
  assert.equal(webPage.primaryImageOfPage["@id"], discoverUrl + "#image");
  assert.equal(webPage.image["@id"], discoverUrl + "#image");
  assert.equal(image["@id"], discoverUrl + "#image");
  assert.equal(image.contentUrl, discoverUrl);
  assert.equal(image.url, discoverUrl);
  assert.equal(image.thumbnailUrl, socialUrl);
  assert.equal(image.width, 1200);
  assert.equal(image.height, 675);
  assert.equal(image.encodingFormat, "image/jpeg");
  assert.equal(image.dateCreated, "2018-02-17");
  assert.equal(image.creator["@type"], "Organization");
  assert.equal(image.creator.name, "National Park Service");
  assert.equal(image.copyrightHolder.name, "National Park Service");
  assert.equal(image.license, assetPage);
  assert.ok(image.creditText.includes("National Park Service (NPS)"));
  assert.match(image.copyrightNotice, /Public domain: Full Granting Rights/);
  assert.equal(image.representativeOfPage, true);
});

test("visible attribution credits the historical preview photograph", () => {
  assert.ok(page.includes('Built by <a href="https://chrisizworski.com/chris-izworski/">Chris Izworski</a>'));
  assert.ok(page.includes("Social preview photograph:"));
  assert.ok(page.includes('href="' + assetPage + '"'));
  assert.ok(page.includes("National Park Service (NPS)"));
  assert.ok(page.includes("Photographed February 17, 2018; archival image, not current conditions."));
  assert.ok(page.includes('href="/assets/white-christmas-hero-final.webp"'), "existing on-page hero preload remains unchanged");
});

test("local Visual Discovery manifest records the canonical, source rights and hashes", () => {
  assert.equal(catalog.version, 1);
  assert.equal(entry.canonical, "https://chrisizworski.com/white-christmas-michigan/");
  assert.equal(entry.status, "ready-for-owner-preview");
  assert.equal(entry.sourceUrl, assetPage);
  assert.match(entry.rights, /Public domain: Full Granting Rights/);
  assert.equal(entry.originalSource.dimensions[0], 4608);
  assert.equal(entry.originalSource.dimensions[1], 3456);
  assert.equal(entry.originalSource.sha256, "e3f3ad9e3d3f93f7acb833164cdece3ab25abcc480812f20148e11441c35a00c");
  assert.equal(entry.originalSource.bytes, 7695083);
  assert.equal(entry.originalSource.fileName, "DSCN2243.JPG");
  assert.equal(entry.sourceSha256, entry.originalSource.sha256);
});

test("source master and public derivatives have exact formats, dimensions, byte counts and hashes", () => {
  const master = readFileSync(path.join(root, "public", entry.source));
  assert.deepEqual(webpDimensions(master), [1600, 900]);
  assert.equal(master.length, 190784);
  assert.equal(sha256(master), "21a5e7ddcd672bd987cfd6baf6baf83086d1173519cc925a15cb70e1b4820117");
  assert.equal(entry.masterSha256, "21a5e7ddcd672bd987cfd6baf6baf83086d1173519cc925a15cb70e1b4820117");

  for (const role of ["social", "discover"]) {
    const output = entry.outputs[role];
    const bytes = readFileSync(path.join(root, "public", output.path.replace(/^\//, "")));
    assert.deepEqual(jpegDimensions(bytes), output.size);
    assert.equal(bytes.length, output.bytes);
    assert.equal(sha256(bytes), output.sha256);
    assert.ok(bytes.length <= 300 * 1024, role + " derivative must remain under 300 KiB");
  }
});

test("all six reviewed thumbnails remain present and match their pinned dimensions and hashes", () => {
  assert.deepEqual(entry.evidence.thumbnailWidths, [160, 390, 600]);
  assert.equal(entry.evidence.thumbnailReview, "pass");
  assert.equal(entry.evidence.thumbnails.length, 6);
  for (const thumb of entry.evidence.thumbnails) {
    const bytes = readFileSync(path.join(root, thumb.path));
    assert.deepEqual(jpegDimensions(bytes), thumb.size);
    assert.equal(bytes.length, thumb.bytes);
    assert.equal(sha256(bytes), thumb.sha256);
  }
});
