"use strict";

const Module = require("node:module");
const originalResolveFilename = Module._resolveFilename;

Module._resolveFilename = function resolveWithPrismaTsFallback(
  request,
  parent,
  isMain,
  options,
) {
  try {
    return originalResolveFilename.call(this, request, parent, isMain, options);
  } catch (error) {
    if (
      error &&
      error.code === "MODULE_NOT_FOUND" &&
      typeof request === "string" &&
      request.startsWith(".") &&
      request.endsWith(".js")
    ) {
      return originalResolveFilename.call(
        this,
        `${request.slice(0, -3)}.ts`,
        parent,
        isMain,
        options,
      );
    }
    throw error;
  }
};
