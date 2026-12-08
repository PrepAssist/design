import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve(
  'node_modules/react-native-nitro-modules/ios/turbomodule/NativeNitroModules+NewArch.mm',
);

if (fs.existsSync(target)) {
  const src = fs.readFileSync(target, 'utf8');
  const legacySignature = '- (void)installJSIBindingsWithRuntime:(jsi::Runtime&)runtime {';
  const rn88Selector = 'installJSIBindingsWithRuntime:(jsi::Runtime&)runtime\n                          callInvoker:';
  if (!src.includes(rn88Selector) && src.includes(legacySignature)) {
    const fixed = `- (void)installJSIBindingsWithRuntime:(jsi::Runtime&)runtime
                          callInvoker:(const std::shared_ptr<react::CallInvoker>&)callInvoker {
  _callInvoker = callInvoker;
  [self installJSIBindingsWithRuntime:runtime];
}

${legacySignature}`;
    fs.writeFileSync(target, src.replace(legacySignature, fixed));
    console.log('[fix-ios-rn88] Patched NativeNitroModules+NewArch.mm for RN 0.88 callInvoker selector');
  }
}
