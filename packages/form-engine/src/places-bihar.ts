/**
 * Bihar's 38 districts, as option lists caption them in English and Hindi.
 * docs/FORM_ENGINE.md §7 (choice aliases).
 *
 * Bihar portals mix scripts: RTPS lists districts in English, the pension, ration-card and
 * scholarship portals often only in Hindi, and the customer profile holds whichever script the
 * source document was in. Each group is one district and nothing else — the official English
 * name, its common romanised spellings, and its Hindi spellings (with and without nukta /
 * chandrabindu, and चम्पारण / चंपारण). A district's headquarters town is deliberately not an
 * alias (Chapra is not Saran); "Saran (Chapra)" style captions are read by splitting the
 * bracket in choice-aliases.ts instead.
 *
 * Names only — no codes or boundaries — so this needs no update when a portal renumbers.
 */
export const BIHAR_DISTRICT_GROUPS: readonly (readonly string[])[] = [
  ['araria', 'अररिया'],
  ['arwal', 'अरवल'],
  ['aurangabad', 'औरंगाबाद'],
  ['banka', 'बांका', 'बाँका'],
  ['begusarai', 'बेगूसराय', 'बेगुसराय'],
  ['bhagalpur', 'भागलपुर'],
  ['bhojpur', 'भोजपुर'],
  ['buxar', 'बक्सर'],
  ['darbhanga', 'दरभंगा'],
  [
    'east champaran',
    'purbi champaran',
    'purvi champaran',
    'purba champaran',
    'पूर्वी चंपारण',
    'पूर्वी चम्पारण',
  ],
  // Officially renamed Gaya Ji in 2025; portals show either.
  ['gaya', 'gaya ji', 'gayaji', 'गया', 'गया जी', 'गयाजी'],
  ['gopalganj', 'गोपालगंज'],
  ['jamui', 'जमुई'],
  ['jehanabad', 'jahanabad', 'जहानाबाद'],
  ['kaimur', 'kaimur bhabua', 'कैमूर'],
  ['katihar', 'कटिहार'],
  ['khagaria', 'खगड़िया', 'खगडि़या', 'खगरिया'],
  ['kishanganj', 'किशनगंज'],
  ['lakhisarai', 'लखीसराय'],
  ['madhepura', 'मधेपुरा'],
  ['madhubani', 'मधुबनी'],
  ['munger', 'monghyr', 'मुंगेर'],
  ['muzaffarpur', 'मुजफ्फरपुर', 'मुज़फ़्फ़रपुर', 'मुजफ़्फ़रपुर'],
  ['nalanda', 'नालंदा', 'नालन्दा'],
  ['nawada', 'नवादा'],
  ['patna', 'पटना'],
  ['purnia', 'purnea', 'पूर्णिया', 'पूर्णियाँ', 'पूर्णियां'],
  ['rohtas', 'रोहतास'],
  ['saharsa', 'सहरसा'],
  ['samastipur', 'समस्तीपुर'],
  ['saran', 'सारण'],
  ['sheikhpura', 'शेखपुरा'],
  ['sheohar', 'शिवहर'],
  ['sitamarhi', 'सीतामढ़ी', 'सीतामढी'],
  ['siwan', 'सीवान', 'सिवान'],
  ['supaul', 'सुपौल'],
  ['vaishali', 'वैशाली'],
  [
    'west champaran',
    'paschim champaran',
    'pashchim champaran',
    'पश्चिम चंपारण',
    'पश्चिमी चंपारण',
    'पश्चिम चम्पारण',
    'पश्चिमी चम्पारण',
  ],
];

/** The state itself, for Hindi-only state dropdowns. */
export const BIHAR_STATE_GROUP: readonly string[] = ['bihar', 'बिहार'];
