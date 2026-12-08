const ts = require('typescript');

// Pure engine tests need no Expo runtime or Babel preset. Full typing is checked by tsc.
module.exports = {
  process(sourceText, sourcePath) {
    const result = ts.transpileModule(sourceText, {
      fileName: sourcePath,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, sourceMap: true, jsx: ts.JsxEmit.ReactJSX },
    });
    return { code: result.outputText, map: result.sourceMapText };
  },
};
