import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOTS = ['app', 'components', 'features', 'store', 'lib'];
const SOURCE = /\.(?:tsx?|jsx?|mjs)$/;

// docs/ARCHITECTURE.md §4; TECH_STACK §4 / AI-1 and PHR-1 forbid client provider/telemetry SDKs.
const PROVIDER_PACKAGES = [
  /^openai(?:\/|$)/, /^@anthropic-ai\/sdk(?:\/|$)/, /^@ai-sdk\//, /^ai(?:\/|$)/,
  /^@google\/generative-ai(?:\/|$)/, /^firebase(?:\/|$)/, /^@supabase\//,
  /^@sentry\//, /^posthog-/, /^@segment\//, /^mixpanel-/, /^@amplitude\//,
  /^@bugsnag\//, /^@datadog\//,
];

// docs/ARCHITECTURE.md §4–§5: native data access belongs behind infrastructure/services.
const NATIVE_DATA = /^(?:expo-sqlite|expo-file-system|expo-sharing|expo-image-picker|expo-image-manipulator)(?:\/|$)/;
// docs/ARCHITECTURE.md §4–§5; TECH_STACK §3: HealthKit belongs only to health services.
const HEALTHKIT = /healthkit|^react-native-health(?:\/|$)/i;
// docs/ARCHITECTURE.md §4, TRN-11: workout progression modules (`workouts.progression*.ts`, tests included).
const PROGRESSION_MODULE = /^features\/workouts\/workouts\.progression(?:\.[\w-]+)*\.ts$/;
// docs/ARCHITECTURE.md §4; slice 2 (DATA-4): one native share adapter, behind the data feature's services.
const SHARE_ADAPTER = 'features/data/services/share.ts';
// docs/ARCHITECTURE.md §4, BUILD-1: synthetic food answers, reached only through the variant test in recognition.ts.
const RECOGNITION_FIXTURE = 'features/food/services/recognition-fixture.ts';
const RECOGNITION_FIXTURE_USERS = ['features/food/services/recognition.ts', 'features/food/verification.ts', 'features/food/verification.test.ts'];
// docs/ARCHITECTURE.md §4; slice 11 (D5): the scripted coach has one importer, which must not import it statically.
const SCRIPTED_COACH = /^features\/coach\/services\/scripted-coaching(?:\.ts)?$/;
const COACH_COMPOSITION = 'features/coach/services/coaching.ts';
// TECH_STACK §6 AI-1: only the Worker talks to a model provider or FoodData Central, so their hosts never appear in the app.
const PROVIDER_HOST = /\b(?:api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|api\.nal\.usda\.gov)\b/i;
// TECH_STACK §6 AI-1: one validated wrapper reaches the signing key.
const PROXY_KEY_ADAPTER = 'lib/native/proxy-key.ts';
// docs/ARCHITECTURE.md §4, BUILD-1: fixture code and the one file that may load it, behind the variant test.
const FIXTURE_MODULE = /^features\/(?:verification\/(?:verification\.registry|services\/verification-loader)|[^/]+\/verification)(?:\.ts)?$/;
const FIXTURE_GATE = 'features/verification/verification.gate.ts';
const VARIANT_TEST = "process.env.EXPO_PUBLIC_APP_VARIANT === 'verification'";

// docs/ARCHITECTURE.md §4 (SAFE-8): what the coach may use from safety. Records, episodes and the export stay out of
// the Coaching Context because nothing that reads them is on this list.
const COACH_SAFETY_CONTRACT = new Set([
  'checkText', 'recordModelEscalation', 'markOverridden', 'escalationCard', 'dial', 'useEscalationCall', 'SafetyError', 'SafetyErrorCode',
  'EscalationCardViewModel', 'EscalationAction', 'EscalationTier', 'TextCheckResult', 'TextCheckSource', 'DialTarget',
]);
// docs/ARCHITECTURE.md §4 (§10b): safety fixtures and seeds never reach an owner bundle.
const SAFETY_VERIFICATION_MODULE = /^features\/safety\/(?:safety\.fixtures|safety\.seed|verification|services\/verification-tools)(?:\.ts)?$/;
const SAFETY_VERIFICATION_LOADER = 'features/safety/services/load-verification-tools.ts';

function filesIn(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? filesIn(file) : entry.isFile() && SOURCE.test(file) ? [file] : [];
  });
}

/** True for `<variant test> ? require('…') : …`, the only form the bundler removes from owner builds. */
function behindVariantTest(node, source) {
  if (!ts.isCallExpression(node) || node.expression.getText(source) !== 'require') return false;
  let child = node;
  while (ts.isAsExpression(child.parent) || ts.isParenthesizedExpression(child.parent)) child = child.parent;
  return ts.isConditionalExpression(child.parent) && child.parent.whenTrue === child && child.parent.condition.getText(source) === VARIANT_TEST;
}

function localTarget(root, file, specifier) {
  if (!specifier.startsWith('@/') && !specifier.startsWith('.')) return null;
  const target = specifier.startsWith('@/') ? path.resolve(root, specifier.slice(2)) : path.resolve(path.dirname(file), specifier);
  const resolved = [target, ...['.ts', '.tsx', '.js', '.jsx', '.mjs'].map((ext) => target + ext), path.join(target, 'index.ts')]
    .find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
  return path.relative(root, resolved ?? target).split(path.sep).join('/');
}

export function checkArchitecture(root = process.cwd()) {
  root = path.resolve(root);
  const violations = [];
  for (const file of ROOTS.flatMap((directory) => filesIn(path.join(root, directory)))) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    const [layer, domain] = relative.split('/');
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const add = (node, rule, message, section) => violations.push({
      path: relative, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, rule, message, section,
    });
    const zustandFactories = new Set();
    const zustandNamespaces = new Set();
    const styleSheets = new Set(['StyleSheet']);
    const nativeModals = new Set();
    const reactNativeNamespaces = new Set();
    const isHealthService = relative.startsWith('features/health/services/');
    const nativeModuleLoaders = new Set(['requireNativeModule', 'requireOptionalNativeModule']);

    function checkImport(node, specifier, typeOnly = false, names = []) {
      const target = localTarget(root, file, specifier);
      const dependency = target?.split('/')[0];
      const isPackage = target === null;
      const healthNativeModule = /^modules\/motive-healthkit(?:\/|$)/.test(target ?? specifier);
      // docs/ARCHITECTURE.md §4: no concrete provider SDKs in the application source tree.
      if (isPackage && PROVIDER_PACKAGES.some((pattern) => pattern.test(specifier))) {
        add(node, 'provider-sdk', `Provider/telemetry package '${specifier}' is forbidden.`, 4);
      }
      // docs/ARCHITECTURE.md §4: HealthKit adapters are owned by the health service boundary.
      if (((isPackage && HEALTHKIT.test(specifier)) || healthNativeModule) && !isHealthService) {
        add(node, 'healthkit-boundary', `HealthKit reference '${specifier}' belongs in features/health/services/.`, 4);
      }
      // docs/ARCHITECTURE.md §2, §5: shared client stores live only in /store.
      // docs/ARCHITECTURE.md §4: the native share sheet is reached only through the data feature's share adapter.
      if (isPackage && /^expo-sharing(?:\/|$)/.test(specifier) && relative !== SHARE_ADAPTER && relative !== SHARE_ADAPTER.replace(/\.ts$/, '.test.ts')) {
        add(node, 'native-share', `Native share '${specifier}' belongs only in ${SHARE_ADAPTER}.`, 4);
      }
      if (/^modules\/motive-proxy-key(?:\/|$)/.test(target ?? specifier) && relative !== PROXY_KEY_ADAPTER) {
        add(node, 'proxy-key-boundary', `Proxy key reference '${specifier}' belongs only in ${PROXY_KEY_ADAPTER}.`, 4);
      }
      if (target === RECOGNITION_FIXTURE.replace(/\.ts$/, '') || target === RECOGNITION_FIXTURE) {
        if (!RECOGNITION_FIXTURE_USERS.includes(relative)) add(node, 'recognition-fixture', `The fixture adapter '${specifier}' is reachable only from ${RECOGNITION_FIXTURE_USERS[0]}.`, 4);
      }
      if (isPackage && /^zustand(?:\/|$)/.test(specifier) && layer !== 'store') {
        add(node, 'store-placement', 'Zustand imports belong in store/.', 5);
      }
      // docs/ARCHITECTURE.md §4 (TRN-11): Health Signals have no authority over training, so the progression
      // rules cannot import features/health, including type-only and deep imports. Linking may (SIG-9).
      if (PROGRESSION_MODULE.test(relative) && (target === 'features/health' || (target ?? '').startsWith('features/health/'))) {
        add(node, 'progression-health', `Progression rules cannot import '${specifier}' (TRN-11).`, 4);
      }
      // docs/ARCHITECTURE.md §4, BUILD-1: no path in an owner build reaches the fixture loader.
      const fixtureTarget = FIXTURE_MODULE.test(target ?? '');
      const fixtureImporter = FIXTURE_MODULE.test(relative) || SAFETY_VERIFICATION_MODULE.test(relative) || (layer === 'features' && /\.test\.ts$/.test(relative));
      if (fixtureTarget && !fixtureImporter && !(relative === FIXTURE_GATE && (typeOnly || behindVariantTest(node, source)))) {
        add(node, 'verification-gate', `Fixture module '${specifier}' is reachable only from ${FIXTURE_GATE}, behind the variant test.`, 4);
      }
      if (relative.startsWith('features/coach/') && /^features\/safety(?:\/index\.ts)?$/.test(target ?? '') && names.some((name) => !COACH_SAFETY_CONTRACT.has(name))) {
        add(node, 'coach-safety', `The coach may use only the safety text contract from '${specifier}' (SAFE-8).`, 4);
      }
      // The export registry reads every record, escalations included.
      if (relative.startsWith('features/coach/') && /^features\/data(?:\/index\.ts)?$/.test(target ?? '') && names.some((name) => ['*', 'exportSections'].includes(name))) {
        add(node, 'coach-safety', `The coach can't use the export registry from '${specifier}': it holds escalation records (SAFE-8).`, 4);
      }
      if (relative === 'features/safety/index.ts' && /^features\/safety\/services\/safety-repository(?:\.ts)?$/.test(target ?? '')) {
        add(node, 'safety-records', 'The safety repository is private: keep it out of the public index (SAFE-8).', 4);
      }
      if (SAFETY_VERIFICATION_MODULE.test(target ?? '') && !typeOnly && !SAFETY_VERIFICATION_MODULE.test(relative)
        && !/^features\/safety\/.*\.test\.ts$/.test(relative) && !relative.startsWith('features/verification/')
        && !(relative === SAFETY_VERIFICATION_LOADER && ts.isConditionalExpression(node.parent) && node.parent.whenTrue === node && node.parent.condition.getText(source) === VARIANT_TEST)) {
        add(node, 'verification-only', `Load '${specifier}' only through ${SAFETY_VERIFICATION_LOADER}, behind the inlined variant check.`, 4);
      }
      if (SCRIPTED_COACH.test(target ?? '') && relative !== 'features/coach/services/coaching.test.ts'
        && (relative !== COACH_COMPOSITION || (!typeOnly && !ts.isCallExpression(node)))) {
        add(node, 'scripted-coach', `The scripted coach is reachable only from ${COACH_COMPOSITION}, by a require behind the variant test.`, 4);
      }
      // docs/ARCHITECTURE.md §4: enforce the importer/dependency table, including type-only contracts.
      let forbidden = false;
      const publicFeature = /^features\/[^/]+\/index\.ts$/.test(target ?? '');
      const featureContract = publicFeature || /^features\/([^/]+)\/\1\.(?:types|schemas)\.ts$/.test(target ?? '');
      // docs/ARCHITECTURE.md §4: routes use only the public feature index.
      if (layer === 'app' && dependency === 'features') {
        forbidden = !publicFeature;
      } else if (layer === 'components' && target !== null) {
        forbidden = dependency !== 'components' && !(target === 'lib/theme' || target.startsWith('lib/theme/')) && !(typeOnly && featureContract);
      } else if (layer === 'features' && target !== null) {
        // docs/ARCHITECTURE.md §4–§5: feature hooks/services may read shared client stores.
        forbidden = (!['features', 'lib', 'store'].includes(dependency) && !(isHealthService && healthNativeModule)) || (dependency === 'features' && target.split('/')[1] !== domain && !/^features\/[^/]+\/index\.ts$/.test(target) && !(fixtureTarget && fixtureImporter));
      } else if (layer === 'store' && target !== null) {
        // docs/ARCHITECTURE.md §4: independent stores depend only on domain types and pure lib utilities/contracts.
        // A colocated test may import the one store it covers (ARCHITECTURE §2, §8).
        const subject = relative.replace(/\.test\.tsx?$/, '.ts');
        forbidden = !(dependency === 'features' && typeOnly) && !/^lib\/(?:utils|contracts)\//.test(target) && !(subject !== relative && target === subject);
      } else if (layer === 'lib' && target !== null) {
        forbidden = ROOTS.filter((name) => name !== 'lib').includes(dependency);
      }
      if (isPackage && ['app', 'components', 'store'].includes(layer) && NATIVE_DATA.test(specifier)) forbidden = true;
      if (isPackage && layer === 'store' && /^@tanstack\/react-query(?:\/|$)/.test(specifier)) forbidden = true;
      // docs/ARCHITECTURE.md §4–§5: all Query access belongs in feature hooks, not components.
      if (isPackage && layer === 'components' && /^@tanstack\/react-query(?:\/|$)/.test(specifier)) forbidden = true;
      if (isPackage && ['app', 'components', 'store'].includes(layer) && specifier === 'react-native' && names.some((name) => ['NativeModules', 'TurboModuleRegistry'].includes(name))) forbidden = true;
      if (forbidden) add(node, 'import-boundary', `${layer}/ cannot import '${specifier}'${typeOnly ? ' (type-only)' : ''}.`, 4);
    }

    // docs/ARCHITECTURE.md §2, §4: features contain no JSX, including JSX-designated files.
    if (layer === 'features' && /\.[jt]sx$/.test(file)) add(source, 'feature-jsx', 'Features must not contain .tsx/.jsx files.', 4);
    let stores = 0;
    function visit(node) {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        const elements = bindings && ts.isNamedImports(bindings) ? bindings.elements : [];
        const typeOnly = !!clause?.isTypeOnly || (!!elements.length && !clause?.name && elements.every((element) => element.isTypeOnly));
        const specifier = node.moduleSpecifier.text;
        checkImport(node, specifier, typeOnly, bindings && ts.isNamespaceImport(bindings) ? ['*'] : elements.map((element) => (element.propertyName ?? element.name).text));
        if (['expo', 'expo-modules-core'].includes(specifier) && !typeOnly) {
          for (const element of elements) {
            if (['requireNativeModule', 'requireOptionalNativeModule'].includes((element.propertyName ?? element.name).text)) nativeModuleLoaders.add(element.name.text);
          }
        }
        if (/^zustand(?:\/|$)/.test(specifier) && !typeOnly) {
          for (const element of elements) if (['create', 'createStore'].includes((element.propertyName ?? element.name).text)) zustandFactories.add(element.name.text);
          if (bindings && ts.isNamespaceImport(bindings)) zustandNamespaces.add(bindings.name.text);
          if (clause?.name) zustandFactories.add(clause.name.text);
        }
        if (specifier === 'react-native') {
          for (const element of elements) if ((element.propertyName ?? element.name).text === 'StyleSheet') styleSheets.add(element.name.text);
          for (const element of elements) if ((element.propertyName ?? element.name).text === 'Modal') nativeModals.add(element.name.text);
          if (bindings && ts.isNamespaceImport(bindings)) reactNativeNamespaces.add(bindings.name.text);
        }
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const elements = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : [];
        checkImport(node, node.moduleSpecifier.text, node.isTypeOnly || (!!elements.length && elements.every((element) => element.isTypeOnly)), elements.length ? elements.map((element) => (element.propertyName ?? element.name).text) : ['*']);
      } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
        checkImport(node, node.argument.literal.text, true);
      } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        checkImport(node, node.arguments[0].text, false, ['*']);
      }
      // TECH_STACK HK-2: Expo's generic native loader must not bypass the health boundary.
      if (!isHealthService && ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text === 'MotiveHealthKit') {
        const callee = node.expression;
        const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text :
          ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression) ? callee.argumentExpression.text : '';
        if (nativeModuleLoaders.has(name)) add(node, 'healthkit-boundary', 'MotiveHealthKit belongs in features/health/services/.', 4);
      }
      // TECH_STACK §6 AI-1: naming the key module in any call bypasses the wrapper, whatever the loader is called.
      if (relative !== PROXY_KEY_ADAPTER && ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text === 'MotiveProxyKey') {
        add(node, 'proxy-key-boundary', `MotiveProxyKey belongs only in ${PROXY_KEY_ADAPTER}.`, 4);
      }
      if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) && PROVIDER_HOST.test(node.text)) {
        add(node, 'provider-host', 'Only the AI-1 Worker may call a model provider or FoodData Central.', 4);
      }
      // docs/ARCHITECTURE.md §4 (DATA-7): a safety log line carries an error code or a count, never an id or text.
      if (relative.startsWith('features/safety/') && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'logEvent' && node.arguments[1]
        && !(ts.isObjectLiteralExpression(node.arguments[1]) && node.arguments[1].properties.every((property) => ts.isPropertyAssignment(property) && ['errorCode', 'count'].includes(property.name.getText(source))))) {
        add(node, 'safety-logging', 'Safety logs carry only errorCode or count.', 4);
      }
      // docs/ARCHITECTURE.md §2, §4: catch JSX syntax as well as JSX file extensions.
      if (layer === 'features' && !/\.[jt]sx$/.test(file) && (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node))) add(node, 'feature-jsx', 'Features must not contain JSX.', 4);
      // docs/ARCHITECTURE.md §3: NativeWind replaces style props; navigator chrome uses the token theme.
      if (['app', 'components', 'features'].includes(layer)) {
        if (ts.isJsxAttribute(node)) {
          const name = node.name.getText(source);
          const tag = node.parent.parent.tagName;
          // Modal's presentationStyle selects native sheet behavior, not visual styling (§3).
          const modalPresentation = name === 'presentationStyle' && ((ts.isIdentifier(tag) && nativeModals.has(tag.text)) ||
            (ts.isPropertyAccessExpression(tag) && tag.name.text === 'Modal' && reactNativeNamespaces.has(tag.expression.getText(source))));
          if (/^(?:style|.*Style)$/.test(name) && !modalPresentation) add(node, 'inline-style', 'Use NativeWind classes or the navigation theme, not JSX style attributes.', 3);
        }
        if (['app', 'components'].includes(layer) && (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && ts.isObjectLiteralExpression(node.parent)) {
          const name = ts.isComputedPropertyName(node.name) ? node.name.expression : node.name;
          if ((ts.isIdentifier(name) || ts.isStringLiteral(name)) && /Style$/.test(name.text)) add(node, 'inline-style', 'Use the navigation theme, not style options.', 3);
        }
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'create') {
          const owner = node.expression.expression;
          if ((ts.isIdentifier(owner) && styleSheets.has(owner.text)) || (ts.isPropertyAccessExpression(owner) && owner.name.text === 'StyleSheet' && reactNativeNamespaces.has(owner.expression.getText(source)))) add(node, 'inline-style', 'Use NativeWind classes, not StyleSheet.create.', 3);
        }
      }
      // docs/ARCHITECTURE.md §5: one focused Zustand store per file (including curried factories).
      if (layer === 'store' && ts.isCallExpression(node)) {
        const callee = node.expression;
        const factory = (ts.isIdentifier(callee) && (zustandFactories.has(callee.text) || ['create', 'createStore'].includes(callee.text))) || (ts.isPropertyAccessExpression(callee) && zustandNamespaces.has(callee.expression.getText(source)) && ['create', 'createStore'].includes(callee.name.text));
        if (factory && ++stores > 1) add(node, 'store-count', 'Only one create/createStore call is allowed per store file.', 5);
      }
      // docs/ARCHITECTURE.md §4: infrastructure owns logging; DATA-7 forbids bypassing lib/logger.ts.
      if (relative !== 'lib/logger.ts' && (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && node.expression.getText(source) === 'console') add(node, 'console-usage', 'Use lib/logger.ts instead of console.', 4);
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return violations;
}
