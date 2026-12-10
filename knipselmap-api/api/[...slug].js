"use strict";

const { handle } = require("../lib/router");

module.exports = function (req, res) {
  return handle(req, res);
};
