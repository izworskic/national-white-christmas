'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {handler} = require('../lib/christmas-page');
const {storedClimatology, christmasTarget} = require('./national-white-christmas').pageSources;

module.exports = handler(
  () => fs.readFileSync(path.join(process.cwd(), 'public/national-tools/white-christmas/index.html'), 'utf8'),
  storedClimatology, christmasTarget
);
