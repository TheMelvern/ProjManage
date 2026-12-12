import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import postcss from 'postcss';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']});
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
assert.ok(existsSync(new URL('../../docs/design/ui-design-ecosystem.md',import.meta.url)),'Missing design specification');
assert.ok(read('AGENTS.md').includes('docs/design/ui-design-ecosystem.md'),'Repository instructions must reference the design contract');
const requested=process.env.PMO_UI_BASE;
const base=requested&&!/^0+$/.test(requested)?requested:git('rev-parse','HEAD^').trim();
assert.match(base,/^[a-f0-9]{40}$/i,'Design check requires an exact base commit SHA');
git('cat-file','-e',base+'^{commit}');
const files=git('diff','--name-only','--diff-filter=ACMR',base,'HEAD','--','frontend/src').trim().split('\n').filter(path=>path.endsWith('.css'));
const allFiles=git('ls-files','frontend/src').trim().split('\n').filter(path=>path.endsWith('.css'));
const foundation=new Set(['frontend/src/styles/shared/tokens.css','frontend/src/styles/shared/themes.css']);
const focusOwner='frontend/src/styles/shared/field-controls.css';
const raw=/(?:#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\b(?:white|black)\b)/i;
function violations(path,source){
  const found=new Map();
  postcss.parse(source,{from:path}).walkDecls(decl=>{
    const prop=decl.prop.toLowerCase(),value=decl.value;
    const selector=decl.parent?.selector??'';
    const visual=/^(?:color|background(?:-.+)?|border(?:-.+)?|outline(?:-.+)?|box-shadow|text-shadow|fill|stroke|accent-color|caret-color)$/.test(prop);
    const literal=!foundation.has(path)&&visual&&raw.test(value);
    const conflictingFocus=path!==focusOwner&&/:focus(?:-visible|-within)?\b/.test(selector)&&decl.important&&/^(?:outline(?:-.+)?|box-shadow|border-color)$/.test(prop);
    if(!literal&&!conflictingFocus)return;
    const key=selector.trim().replace(/\s+/g,' ')+' | '+prop+': '+value.trim();
    found.set(key,(found.get(key)??0)+1);
  });
  return found;
}
// Every application icon is rendered by the shared Astryx adapter with pinned Bootstrap artwork. Chart SVG is data, not icon artwork.
const iconOwner='frontend/src/components/Icon.tsx';
const dataVisualizations=new Set(['frontend/src/views/modules/projects/DeliveryAnalytics.tsx']);
const sourceFiles=git('ls-files','frontend/src').trim().split('\n').filter(path=>/\.(?:tsx?|jsx?|css)$/.test(path));
const iconViolations=[];
const directIconLibrary=/\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)['"](?:lucide-react(?:\/[^'"]*)?|bootstrap-icons(?:\/[^'"]*)?|@astryxdesign\/core\/Icon)['"]/;
for(const path of sourceFiles){
  const source=read(path);
  if(path!==iconOwner&&directIconLibrary.test(source))iconViolations.push(path+': import icons through the shared Icon component');
  if(/<svg\b/i.test(source)&&path!==iconOwner&&!dataVisualizations.has(path))iconViolations.push(path+': authored icon SVG bypasses Astryx');
  if(/data:image\/svg\+xml/i.test(source))iconViolations.push(path+': embedded SVG icon bypasses Astryx');
  if(path.endsWith('.css')){
    postcss.parse(source,{from:path}).walkDecls('clip-path',decl=>{
      if((decl.parent?.selector??'').includes('.sprint-story-mark')&&decl.value!=='none')iconViolations.push(path+': story markers use the shared bookmark icon');
    });
  }
}
assert.match(read(iconOwner),/@astryxdesign\/core\/Icon/,'Canonical icons must use the supported Astryx renderer');
assert.match(read(iconOwner),/Bootstrap Icons v1\.13\.2/,'Canonical artwork must be pinned');
assert.match(read(iconOwner),/data-icon-family="bootstrap"/,'Canonical icons must declare their Bootstrap glyph family');
const aliasSource=read(iconOwner).split('const iconGlyphNames = {')[1].split('} as const')[0];
const filledAliases=[...aliasSource.matchAll(/^  (\w+): '([^']+)',$/gm)];
assert.equal(filledAliases.length,68,'Existing semantic aliases remain available');
assert.equal(filledAliases.filter(([, , glyph])=>glyph.endsWith('-fill')||glyph.startsWith('shield-fill-')).length,47,'Approved filled icon vocabulary remains intact');
const outlineSource=read(iconOwner).split('const outlineGlyphNames = {')[1].split('} as const')[0];
const outlineAliases=[...outlineSource.matchAll(/^  (\w+): '([^']+)',$/gm)];
assert.deepEqual(outlineAliases.map(([,name])=>name),filledAliases.map(([,name])=>name),'Outline and active aliases match');
assert.equal(outlineAliases.filter(([,name,glyph])=>name!=='unread'&&(glyph.endsWith('-fill')||glyph.startsWith('shield-fill-'))).length,0,'No filled idle glyph except unread marker');
assert.equal(outlineAliases.filter(([,name,glyph],index)=>glyph!==filledAliases[index][2]).length,46,'All approved outline/active pairs are retained');
assert.doesNotMatch(read(iconOwner),/from\s*['"]lucide-react/,'Shared application glyphs must not mix Lucide artwork');
assert.ok(existsSync(new URL('../../frontend/public/licenses/bootstrap-icons.txt',import.meta.url)),'Retain upstream MIT license');
assert.match(read(iconOwner),/styles\/shared\/icons\.css/,'Shared icon component imports its canonical stylesheet');
assert.ok(existsSync(new URL('../../frontend/src/styles/shared/icons.css',import.meta.url)),'Canonical icon stylesheet exists');
assert.doesNotMatch(read('frontend/src/styles/shared/typography.css'),/\.pmo-icon\s*\{/,'Base icon rules must not be duplicated in typography');
assert.deepEqual(iconViolations,[],'Application icons must retain one canonical renderer and artwork owner.');
console.log('Icon source contract passed for '+sourceFiles.length+' application files; chart SVG remains a data visualization.');

// Date selection and read-only event months have distinct canonical owners.
// Keep the interactive Calendar and its styles lazy; modules only pass domain data.
const dateFacade='frontend/src/components/SmartDatePicker.tsx';
const calendarOwner='frontend/src/components/astryx/PmoCalendarPopover.tsx';
const monthOwner='frontend/src/components/CalendarMonthView.tsx';
const calendarStyles='frontend/src/styles/shared/calendar.css';
const calendarViolations=[];
const directCalendar=/\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)['"]@astryxdesign\/core\/(?:Calendar(?:\/[^'"]*)?|DateInput(?:\/[^'"]*)?)['"]/;
for(const path of sourceFiles){
  const source=read(path);
  // Erased types do not load or render a second date-control implementation.
  const runtimeSource=source.replace(/\bimport\s+type\b[\s\S]*?\bfrom\s*['"][^'"]+['"];?/g,'');
  if(path!==calendarOwner&&path!==monthOwner&&directCalendar.test(runtimeSource))
    calendarViolations.push(path+': use SmartDatePicker or CalendarMonthView instead of importing a date renderer');
  if(/<input\b[^>]*\btype\s*=\s*(?:\{\s*)?['"]date['"]/i.test(source))
    calendarViolations.push(path+': date fields must use the shared SmartDatePicker');
}
const facade=read(dateFacade),picker=read(calendarOwner),month=read(monthOwner);
// Type-only imports carry props without adding the renderer to the eager graph.
const facadeRuntime=facade.replace(/\bimport\s+type\b[\s\S]*?\bfrom\s*['"][^'"]+['"];?/g,'');
assert.match(facadeRuntime,/\bfunction\s+loadCalendar\s*\(\s*\)\s*\{\s*return\s+calendarImport\s*\?\?=\s*import\s*\(\s*['"]\.\/astryx\/PmoCalendarPopover['"]\s*\)\.then\s*\(/,'Calendar must retain one cached on-demand import');
assert.match(facadeRuntime,/\buseEffect\s*\(\s*\(\s*\)\s*=>\s*\{\s*if\s*\(!open\s*\|\|\s*disabled\s*\|\|\s*calendar\.status\s*!==\s*'loading'\)\s*return;\s*let\s+cancelled\s*=\s*false;\s*loadCalendar\s*\(\s*\)\.then\s*\(/,'Calendar import starts only for an open enabled field');
assert.match(facadeRuntime,/\bconst\s+PmoCalendarPopover\s*=\s*calendar\.status\s*===\s*'loaded'\s*\?\s*calendar\.Component\s*:\s*null/,'Calendar renders its resolved component through explicit loaded state');
assert.equal([...facadeRuntime.matchAll(/\bloadCalendar\s*\(/g)].length,2,'Calendar loader has one declaration and one open-effect invocation');
assert.equal([...facadeRuntime.matchAll(/\bimport\s*\(\s*['"]\.\/astryx\/PmoCalendarPopover['"]\s*\)/g)].length,1,'Calendar has one deferred module boundary');
assert.doesNotMatch(facadeRuntime,/^\s*import(?:\s+[\w$*,{}\s]+\s+from)?\s*['"]\.\/astryx\/PmoCalendarPopover['"]/m,'Calendar renderer must not have an eager import');
assert.doesNotMatch(facadeRuntime,/^\s*import\s*\{[^}]*(?:\blazy\b|\bSuspense\b)[^}]*\}\s*from\s*['"]react['"]/m,'Calendar loading must not reintroduce a Suspense retry throttle');
assert.match(facade,/styles\/shared\/calendar\.css/,'Date facade must use the canonical calendar styles');
assert.match(picker,/import\s*\{[^}]*\bCalendar\b[^}]*\buseCalendarConstraints\b[^}]*\}\s*from\s*['"]@astryxdesign\/core\/Calendar['"]/,'Interactive dates use the released Calendar and constraints hook');
assert.match(picker,/<Calendar\b/,'Calendar adapter must render the real Astryx component');
assert.match(picker,/\buseCalendarConstraints\s*\(/,'Calendar footer and activation must share the released constraints hook');
assert.match(picker,/import\s*['"]@astryxdesign\/core\/astryx\.css['"]/,'Lazy Calendar must include the released component stylesheet');
const headlessImports=[...month.matchAll(/\bimport\s*\{([^}]+)\}\s*from\s*['"]@astryxdesign\/core\/Calendar['"]/g)];
assert.equal(headlessImports.length,1,'Read-only month has one explicit headless API import');
assert.deepEqual(headlessImports[0][1].split(',').map(name=>name.trim()).filter(Boolean).sort(),
  ['useCalendarDays','useCalendarNavigation','type CalendarDay'].sort(),'Read-only months use the released calendar day/navigation hooks only');
assert.match(month,/styles\/shared\/calendar\.css/,'Read-only month must use the canonical calendar styles');
assert.ok(existsSync(new URL('../../'+calendarStyles,import.meta.url)),'Missing canonical calendar stylesheet');
const compatibility='frontend/src/components/SmartDatePicker.css';
if(existsSync(new URL('../../'+compatibility,import.meta.url))){
  const css=postcss.parse(read(compatibility),{from:compatibility});
  const imports=css.nodes.filter(node=>node.type==='atrule'&&node.name==='import');
  assert.equal(imports.length,1,'Date compatibility stylesheet delegates to its canonical owner');
  assert.match(imports[0].params,/styles\/shared\/calendar\.css/);
  assert.ok(css.nodes.every(node=>node.type==='comment'||(node.type==='atrule'&&node.name==='import')),'Date compatibility entry must not retain competing rules');
}
assert.deepEqual(calendarViolations,[],'Application dates must retain their canonical implementation and styling owners.');
console.log('Calendar source contract passed: lazy released Calendar/constraints, shared read-only month, canonical styles and no native date fields.');

// Extended shared-component ownership: prevent reintroducing the retired declarations.
const feedbackOwner='frontend/src/styles/shared/feedback.css';
const overlayOwner='frontend/src/styles/shared/overlays.css';
const filterOwner='frontend/src/styles/shared/filter-controls.css';
assert.match(read('frontend/src/main.tsx'),/styles\/shared\/feedback\.css/,'Legacy status aliases load their shared owner eagerly');
assert.match(read('frontend/src/components/Feedback.tsx'),/styles\/shared\/feedback\.css/);
assert.match(read('frontend/src/components/FilterSummary.tsx'),/styles\/shared\/filter-controls\.css/);
assert.match(read('frontend/src/components/Tooltip.tsx'),/popover="manual"/,'Shared tooltip retains its native top-layer boundary');
for(const owner of [feedbackOwner,overlayOwner,filterOwner])assert.ok(existsSync(new URL('../../'+owner,import.meta.url)),'Missing shared owner '+owner);
for(const path of ['frontend/src/styles/shared/app.css','frontend/src/styles/shared/adaptive-premium.css','frontend/src/styles/shared/product-design.css'])
  assert.doesNotMatch(read(path),/^\s*(?:\.app-shell |\.app-topbar )?\.notification-(?:popover|view-all)[^\n]*\{/m,'Notification preview visual ownership belongs to overlays.css');
assert.doesNotMatch(read('frontend/src/styles/shared/product-design.css'),/^\.record-state(?:\s*\{|:|\[)/m,'Record-state visuals belong to feedback.css');
assert.doesNotMatch(read('frontend/src/styles/shared/workplace-layout.css'),/^\.filter-summary\s*\{/m,'FilterSummary owns its shared stylesheet');
assert.doesNotMatch(read('frontend/src/views/modules/administration/UserAdmin.css'),/\.permission-checkbox\s+input|\.user-access-workflow-status\s+input/,'Permission switches must use the shared field owner');
assert.doesNotMatch(read('frontend/src/styles/shared/adaptive-premium.css'),/^\.profile-modal\b/m,'Profile actions and fields must not be overwritten by compatibility selectors');
assert.doesNotMatch(read('frontend/src/views/modules/administration/ProfileManagementModal.css'),/backdrop-filter\s*:/,'Profile dialog uses the canonical unblurred scrim');
// Release ownership consolidation: actual shell and reusable field structures
// must not drift back into the transitional page styles.
for(const path of ['frontend/src/styles/shared/app.css','frontend/src/styles/shared/adaptive-premium.css','frontend/src/styles/shared/product-design.css','frontend/src/styles/shared/workplace-layout.css']){
  const css=postcss.parse(read(path),{from:path});
  css.walkRules(rule=>{
    assert.ok(!/\.(?:app-sidebar|app-topbar|sidebar-links|workspace-search)(?![\w-])/.test(rule.selector),path+': shell selector belongs to shell.css: '+rule.selector);
  });
}
assert.match(read('frontend/src/main.tsx'),/styles\/shared\/shell\.css/);
assert.match(read('frontend/src/main.tsx'),/styles\/shared\/filter-controls\.css/);
assert.doesNotMatch(read('frontend/src/styles/shared/product-design.css'),/^\.smart-select\s*\{/m,'Select structure belongs to field-controls.css');
assert.doesNotMatch(read('frontend/src/styles/shared/shell.css'),/\.search-field-shell\b/,'Reusable composite search structure belongs to field-controls.css');
postcss.parse(read('frontend/src/styles/shared/typography.css')).walkRules(rule=>{
  if(rule.selector.trim().startsWith('.app-shell '))assert.ok(!/\.(?:app-brand|sidebar-links|nav-category|sidebar-signout|topbar-label|user-label|app-topbar)(?![\w-])/.test(rule.selector),'Shell-specific typography belongs to shell.css: '+rule.selector);
});
let failed=false;
for(const path of files){
  let prior='';try{prior=git('show',base+':'+path);}catch{}
  const old=violations(path,prior),next=violations(path,read(path));
  for(const [key,count] of next){
    if(count>(old.get(key)??0)){console.error(path+': new visual literal or competing focus override: '+key);failed=true;}
  }
}
// Inventory every existing violation, including unchanged modules. It is not a passing conformance score.
let debt=0; const inventory=[];
for(const path of allFiles){
  const found=violations(path,read(path)); const count=[...found.values()].reduce((a,b)=>a+b,0);
  if(count){debt+=count; inventory.push({path,count});}
}
console.log('Existing CSS design debt: '+debt+' declarations across '+inventory.length+' files');
for(const item of inventory.sort((a,b)=>b.count-a.count))console.log(item.count+' '+item.path);
assert.ok(!failed,'Use shared visual tokens and the canonical focus rules.');
assert.equal(debt,0,'Repository-wide CSS design debt remains. Use shared tokens and canonical focus.');
console.log('UI contract passed for '+allFiles.length+' stylesheets; zero raw visual declarations or competing focus overrides. Browser verification remains required.');
