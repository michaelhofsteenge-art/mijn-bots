"use strict";

const { mount } = require("../../../lib/mount");

module.exports = mount(function (id) {
  return ["items", id, "retry"];
});
