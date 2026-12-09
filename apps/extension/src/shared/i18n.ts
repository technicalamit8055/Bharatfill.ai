/**
 * UI copy for the popup and side panel, in English and Hindi (spec §20.3).
 *
 * One flat dictionary per locale rather than a library: the extension is small, MV3 forbids
 * remote message catalogues, and a typed object makes a missing Hindi string a compile error.
 * Counted phrases are functions so each language can place the number where it reads naturally.
 *
 * Operator-facing words are chosen for a busy counter: short, plain, and in the order the work
 * happens. Internal names (field keys, mapping sources) never appear here.
 */

import { settingsStore } from './storage';

export type Locale = 'en' | 'hi';

export function toLocale(value: string | null | undefined): Locale {
  return value === 'hi' ? 'hi' : 'en';
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

const en = {
  // Connect
  connectTitle: 'Fill forms the easy way',
  connectBody:
    'Connect your Bharatfill account once. Then fill supported forms from a saved customer profile.',
  connectButton: 'Connect account',
  connectWaiting: 'Waiting for the dashboard…',
  connectApprove: 'Approve the connection in the tab that just opened, then come back here.',
  safeTitle: 'Your password stays safe',
  safeBody:
    'You sign in on the Bharatfill dashboard. Your password is never typed into this extension.',
  checkingConnection: 'Checking your connection…',
  connected: 'Connected',

  // Header and menu
  refresh: 'Refresh',
  openDashboard: 'Open dashboard',
  disconnect: 'Disconnect',
  moreOptions: 'More options',
  language: 'Language',
  pageNumber: (n: number) => `Page ${n}`,

  // Steps
  stepCustomer: 'Customer',
  stepRead: 'Read form',
  stepFill: 'Check & fill',

  // Customer picker
  fillingFor: 'Filling for',
  selectCustomerFirst: 'Choose who you are filling for',
  change: 'Change',
  cancel: 'Cancel',
  noMobile: 'No mobile on file',
  searchPlaceholder: 'Search name, mobile or code',
  searchLabel: 'Search customers',
  searching: 'Searching…',
  searchFailed: 'Could not search right now.',
  noMatch: 'No customer matches that.',
  searchNetwork: (query: string) => `Search the Assistigo network for ${query}`,
  searchingNetwork: 'Searching the network…',
  networkFailed: 'Could not reach the Assistigo network right now.',
  linkFailed: 'Could not link this customer. Try again.',
  networkNoMatch: 'No customer on the network matches that number.',
  accessOpen: 'Access open',
  accessLocked: 'Locked',
  otherCentre: 'Other centre',
  fromApp: 'BharatDoc app',
  select: 'Select',
  linkToCounter: 'Link to counter',

  // Popup
  roleCannotFill: 'Your role can view customers but not fill forms.',
  startFilling: 'Start filling this page',
  pickCustomerToStart: 'Pick a customer to start.',

  // Idle
  customerDocuments: 'Customer documents',
  idleTitle: 'Open the form, then tap “Read this form”',
  idleBody: 'Bharatfill reads the boxes on the page and matches them to this customer’s details.',
  idleNeedCustomer: 'Choose a customer above to begin.',
  readForm: 'Read this form',
  reading: 'Reading the page…',

  // Errors
  errRead: 'Could not read this page. Open a form page and try again.',
  errNoCustomer: 'Select a customer first.',
  errMapping: 'Could not work out what goes where. You can still fill this form by hand.',
  errFill: 'The fill did not complete. Nothing was submitted.',
  errRetry: 'Could not re-fill the skipped fields.',
  errSaveApp: 'Could not save the application. The fill itself is unaffected.',

  // Review summary
  summaryReady: (n: number) => `${n} ready`,
  summaryCheck: (n: number) => `${n} to check`,
  summaryDocs: (n: number) => `${n} ${plural(n, 'document', 'documents')}`,
  youFillThese: 'You fill these yourself:',
  safetyShort: { captcha: 'CAPTCHA', otp: 'OTP', payment: 'Payment', submit: 'Submit button' },
  sizeUpTo: (size: string) => `up to ${size}`,
  sizeAtLeast: (size: string) => `at least ${size}`,

  // Field rows
  sectionCheck: 'Check these first',
  sectionReady: 'Ready to fill',
  selectAll: 'Select all',
  clearAll: 'Clear all',
  fromProfile: (label: string) => `From profile: ${label}`,
  checkThis: 'Check this one before filling.',
  scriptToLatin:
    'Saved in Hindi, but this box takes English. Type the spelling from the certificate.',
  scriptToHindi: 'Saved in English, but this box takes Hindi. Type it in Hindi.',
  confHigh: 'Good match',
  confMedium: 'Check',
  confLow: 'Unsure',
  confTitle: (pct: number) => `Match confidence ${pct}%`,
  valueFor: (label: string) => `Value for ${label}`,
  unnamedField: 'Unnamed box',
  noMatchesTitle: 'No matches on this page',
  noMatchesMissing:
    'Boxes here were recognised, but this customer’s profile has no value for them yet. Add the details to the profile, then read the form again.',
  noMatchesNone:
    'Nothing here matches this customer’s saved details, or the boxes are already filled.',
  notInProfile: (n: number) => `Not in this customer’s profile (${n})`,
  notInProfileHelp:
    'Recognised on this page, but the profile has no value. Type them on the portal, or add them to the profile and read the form again.',

  // Qualification
  qualTitle: 'Which qualification is this page about?',
  qualLabel: 'Qualification level',
  qual10: '10th',
  qual12: '12th',
  qualGrad: 'Graduation',
  qualNoData: 'no data',
  qualOperator: 'Roll number, passing year, board and marks use the level you picked.',
  qualGuessed:
    'Guessed from the customer’s highest qualification. Match it to the one selected on the page.',
  qualNone: 'No saved education details. Pick the qualification selected on the page.',

  // Documents
  sectionDocs: 'Documents to upload',
  sectionOtherUploads: 'Other upload boxes',
  catPhoto: 'Photo',
  catSignature: 'Signature',
  catPdf: 'PDF',
  catUpload: 'Upload',
  docPrepared: 'Prepared',
  docOriginal: 'Original',
  autoMatched: 'Auto-matched',
  docAutoNotice: (n: number) =>
    `${n} ${plural(n, 'document was', 'documents were')} picked automatically. Check before you fill.`,
  docNoneOnProfile: 'No file for this on the customer’s profile yet.',
  docTapToAttach: 'Tap a file to attach it.',
  docNotAccepted: 'This box does not take this file type',
  docFitsPortal: 'Fits this portal',
  pageSays: (text: string) => `Page says: ${text}`,
  preview: 'Preview',
  download: 'Download',
  downloaded: 'Downloaded',
  remove: 'Remove',
  chooseFromProfile: 'Choose from profile',
  chooseDifferent: 'Choose a different file',
  prepareInStudio: 'Prepare in Document Tools',
  yourPick: 'Your pick',
  selectedBadge: 'Selected',
  useSuggestion: 'Use a suggestion',
  nothingSuggested: 'Nothing suggested.',
  itAccepts: (what: string) => `It takes ${what}.`,

  // Fill
  fillFields: (n: number) => `Fill ${n} ${plural(n, 'box', 'boxes')}`,
  attachDocs: (n: number) => `Attach ${n} ${plural(n, 'document', 'documents')}`,
  fillAndAttach: (f: number, d: number) =>
    `Fill ${f} ${plural(f, 'box', 'boxes')} & attach ${d} ${plural(d, 'file', 'files')}`,
  filling: 'Filling…',
  fillingAttaching: 'Filling and attaching…',
  fitting: 'Fitting files to the portal…',
  fillNote: 'Nothing is submitted. You check the form and press Submit.',

  // Done
  doneTitle: 'Form filled',
  doneSub: (filled: number, total: number) => `${filled} of ${total} boxes filled`,
  filled: 'Filled',
  skipped: 'Skipped',
  failed: 'Not filled',
  nextStepsTitle: 'Now, on the portal',
  nextCheck: 'Check every filled box',
  nextCaptcha: 'Type the CAPTCHA or OTP yourself',
  nextSubmit: 'Press the portal’s own Submit',
  skippedList: 'Skipped',
  failedList: 'Do these by hand',
  refillSkipped: (n: number) => `Re-fill ${n} skipped ${plural(n, 'box', 'boxes')}`,
  refilling: 'Re-filling…',
  stageDone: (n: number) =>
    `Page ${n} done. After you press Save & Next on the portal, read the next page here.`,
  readNextPage: (n: number) => `Read page ${n}`,
  appLinked: (id: string) => `Application #${id}`,
  view: 'View',
  roamingNoApp:
    'This customer is registered at another centre, so the application can’t be saved here. Note the portal’s reference number.',
  saveApplication: 'Save as an application',
  backToReview: 'Back to review',
  report: 'Report a problem with this form',
  reported: 'Reported — thank you',

  // Customer vault (document picker)
  vault: {
    title: 'Customer vault',
    slotTitle: 'Pick a file for this box',
    fileCount: (n: number) => `${n} ${plural(n, 'file', 'files')} saved`,
    opening: 'Opening the vault…',
    search: 'Search files',
    searchLabel: 'Search this customer’s files',
    groupsLabel: 'File groups',
    groups: {
      all: 'All',
      identity: 'ID & address',
      education: 'Education',
      media: 'Photo & sign',
      other: 'Other',
    },
    docTypes: {
      aadhaar_like: 'Aadhaar-like ID',
      pan: 'PAN card',
      voter_id: 'Voter ID',
      marksheet_10: 'Class 10 marksheet',
      marksheet_12: 'Class 12 marksheet',
      marksheet_graduation: 'Graduation marksheet',
      caste_certificate: 'Caste certificate',
      income_certificate: 'Income certificate',
      residence_certificate: 'Residence certificate',
      photo: 'Photograph',
      signature: 'Signature',
      receipt: 'Receipt',
      application_pdf: 'Application PDF',
      generic: 'Other document',
      unknown: 'Unclassified',
    },
    toolTypes: { photo: 'Prepared photo', signature: 'Prepared signature', pdf: 'Prepared PDF' },
    documentFallback: 'Document',
    portalReady: 'Portal-ready',
    view: 'View',
    download: 'Download',
    saved: 'Saved',
    useFile: 'Use this file',
    selected: 'Selected',
    clearPick: 'Remove pick',
    done: 'Done',
    close: 'Close',
    viewFile: (name: string) => `View ${name}`,
    takes: (formats: string) => `This box takes ${formats}`,
    takesOnly: (formats: string) => `This box takes ${formats} only`,
    wrongType: 'This box can’t take this file type',
    wontTake: (n: number) => `${n} ${plural(n, 'file', 'files')} this box won’t take`,
    noneFit: 'None of the saved files fit this box. You can still view or download them below.',
    lockedError: 'This customer is registered at another centre. Ask them to approve access first.',
    loadError: 'Could not open the files. Check the internet and try again.',
    emptyTitle: 'No files saved yet',
    emptyBody: 'Upload the customer’s documents on the dashboard, then open the vault again.',
    noMatchTitle: 'No file matches',
    noMatchBody: 'Try another word, or tap “All”.',
    note: 'Files are attached only when you press Fill. Nothing is submitted.',
  },
};

export type Copy = typeof en;

const hi: Copy = {
  connectTitle: 'फ़ॉर्म भरें, आसानी से',
  connectBody:
    'एक बार अपना Bharatfill अकाउंट जोड़ें। फिर सहेजी गई ग्राहक प्रोफ़ाइल से फ़ॉर्म भरें।',
  connectButton: 'अकाउंट जोड़ें',
  connectWaiting: 'डैशबोर्ड का इंतज़ार…',
  connectApprove: 'अभी खुले टैब में कनेक्शन स्वीकार करें, फिर यहाँ लौटें।',
  safeTitle: 'आपका पासवर्ड सुरक्षित है',
  safeBody:
    'आप Bharatfill डैशबोर्ड पर साइन इन करते हैं। पासवर्ड इस एक्सटेंशन में कभी नहीं डाला जाता।',
  checkingConnection: 'कनेक्शन जाँच रहे हैं…',
  connected: 'जुड़ा है',

  refresh: 'रीफ़्रेश',
  openDashboard: 'डैशबोर्ड खोलें',
  disconnect: 'डिस्कनेक्ट करें',
  moreOptions: 'और विकल्प',
  language: 'भाषा',
  pageNumber: (n) => `पेज ${n}`,

  stepCustomer: 'ग्राहक',
  stepRead: 'फ़ॉर्म पढ़ें',
  stepFill: 'जाँचें और भरें',

  fillingFor: 'किसके लिए भर रहे हैं',
  selectCustomerFirst: 'चुनें कि किसका फ़ॉर्म भरना है',
  change: 'बदलें',
  cancel: 'रद्द करें',
  noMobile: 'मोबाइल नंबर नहीं है',
  searchPlaceholder: 'नाम, मोबाइल या कोड से खोजें',
  searchLabel: 'ग्राहक खोजें',
  searching: 'खोज रहे हैं…',
  searchFailed: 'अभी खोज नहीं हो पाई।',
  noMatch: 'कोई ग्राहक नहीं मिला।',
  searchNetwork: (query) => `Assistigo नेटवर्क पर ${query} खोजें`,
  searchingNetwork: 'नेटवर्क पर खोज रहे हैं…',
  networkFailed: 'अभी Assistigo नेटवर्क से जुड़ नहीं पाए।',
  linkFailed: 'यह ग्राहक जोड़ा नहीं जा सका। फिर से कोशिश करें।',
  networkNoMatch: 'नेटवर्क पर इस नंबर का कोई ग्राहक नहीं मिला।',
  accessOpen: 'अनुमति मिली',
  accessLocked: 'लॉक है',
  otherCentre: 'दूसरा केंद्र',
  fromApp: 'BharatDoc ऐप',
  select: 'चुनें',
  linkToCounter: 'काउंटर से जोड़ें',

  roleCannotFill: 'आपकी भूमिका ग्राहक देख सकती है, पर फ़ॉर्म नहीं भर सकती।',
  startFilling: 'इस पेज को भरना शुरू करें',
  pickCustomerToStart: 'शुरू करने के लिए ग्राहक चुनें।',

  customerDocuments: 'ग्राहक के दस्तावेज़',
  idleTitle: 'फ़ॉर्म खोलें, फिर “यह फ़ॉर्म पढ़ें” दबाएँ',
  idleBody: 'Bharatfill पेज के बॉक्स पढ़कर उन्हें इस ग्राहक की जानकारी से मिलाता है।',
  idleNeedCustomer: 'शुरू करने के लिए ऊपर ग्राहक चुनें।',
  readForm: 'यह फ़ॉर्म पढ़ें',
  reading: 'पेज पढ़ रहे हैं…',

  errRead: 'यह पेज पढ़ा नहीं जा सका। कोई फ़ॉर्म पेज खोलकर फिर कोशिश करें।',
  errNoCustomer: 'पहले ग्राहक चुनें।',
  errMapping: 'पता नहीं चल पाया कि क्या कहाँ भरना है। आप यह फ़ॉर्म खुद भर सकते हैं।',
  errFill: 'भराई पूरी नहीं हुई। कुछ भी सबमिट नहीं हुआ।',
  errRetry: 'छोड़े गए फ़ील्ड फिर से नहीं भरे जा सके।',
  errSaveApp: 'आवेदन सहेजा नहीं जा सका। भराई पर कोई असर नहीं।',

  summaryReady: (n) => `${n} तैयार`,
  summaryCheck: (n) => `${n} जाँचें`,
  summaryDocs: (n) => `${n} दस्तावेज़`,
  youFillThese: 'ये आप खुद भरें:',
  safetyShort: { captcha: 'कैप्चा', otp: 'ओटीपी', payment: 'भुगतान', submit: 'सबमिट बटन' },
  sizeUpTo: (size) => `${size} तक`,
  sizeAtLeast: (size) => `कम से कम ${size}`,

  sectionCheck: 'पहले इन्हें जाँचें',
  sectionReady: 'भरने के लिए तैयार',
  selectAll: 'सभी चुनें',
  clearAll: 'सभी हटाएँ',
  fromProfile: (label) => `प्रोफ़ाइल से: ${label}`,
  checkThis: 'भरने से पहले इसे जाँच लें।',
  scriptToLatin:
    'हिंदी में सहेजा है, पर यह बॉक्स अंग्रेज़ी लेता है। प्रमाण पत्र वाली स्पेलिंग टाइप करें।',
  scriptToHindi: 'अंग्रेज़ी में सहेजा है, पर यह बॉक्स हिंदी लेता है। हिंदी में टाइप करें।',
  confHigh: 'सही मेल',
  confMedium: 'जाँचें',
  confLow: 'पक्का नहीं',
  confTitle: (pct) => `मेल का भरोसा ${pct}%`,
  valueFor: (label) => `${label} का मान`,
  unnamedField: 'बिना नाम का बॉक्स',
  noMatchesTitle: 'इस पेज पर कोई मेल नहीं',
  noMatchesMissing:
    'यहाँ के बॉक्स पहचाने गए, पर ग्राहक की प्रोफ़ाइल में इनकी जानकारी नहीं है। प्रोफ़ाइल में जोड़ें, फिर फ़ॉर्म दोबारा पढ़ें।',
  noMatchesNone: 'यहाँ कुछ भी ग्राहक की जानकारी से मेल नहीं खाता, या बॉक्स पहले से भरे हैं।',
  notInProfile: (n) => `ग्राहक की प्रोफ़ाइल में नहीं (${n})`,
  notInProfileHelp:
    'इस पेज पर पहचाने गए, पर प्रोफ़ाइल में जानकारी नहीं है। पोर्टल पर खुद भरें, या प्रोफ़ाइल में जोड़कर फ़ॉर्म दोबारा पढ़ें।',

  qualTitle: 'यह पेज किस योग्यता के बारे में है?',
  qualLabel: 'योग्यता स्तर',
  qual10: '10वीं',
  qual12: '12वीं',
  qualGrad: 'स्नातक',
  qualNoData: 'जानकारी नहीं',
  qualOperator: 'रोल नंबर, पास वर्ष, बोर्ड और अंक आपके चुने स्तर से भरे जाएँगे।',
  qualGuessed: 'ग्राहक की सबसे ऊँची योग्यता से अनुमान। पेज पर चुनी योग्यता से मिलाएँ।',
  qualNone: 'शिक्षा की जानकारी सहेजी नहीं है। पेज पर चुनी योग्यता चुनें।',

  sectionDocs: 'अपलोड के दस्तावेज़',
  sectionOtherUploads: 'दूसरे अपलोड बॉक्स',
  catPhoto: 'फ़ोटो',
  catSignature: 'हस्ताक्षर',
  catPdf: 'PDF',
  catUpload: 'अपलोड',
  docPrepared: 'तैयार',
  docOriginal: 'मूल',
  autoMatched: 'अपने-आप चुना',
  docAutoNotice: (n) => `${n} दस्तावेज़ अपने-आप चुने गए। भरने से पहले जाँच लें।`,
  docNoneOnProfile: 'ग्राहक की प्रोफ़ाइल पर इसकी फ़ाइल अभी नहीं है।',
  docTapToAttach: 'जोड़ने के लिए फ़ाइल पर टैप करें।',
  docNotAccepted: 'यह बॉक्स इस प्रकार की फ़ाइल नहीं लेता',
  docFitsPortal: 'इस पोर्टल के लिए सही',
  pageSays: (text) => `पेज पर लिखा है: ${text}`,
  preview: 'देखें',
  download: 'डाउनलोड',
  downloaded: 'डाउनलोड हुआ',
  remove: 'हटाएँ',
  chooseFromProfile: 'प्रोफ़ाइल से चुनें',
  chooseDifferent: 'दूसरी फ़ाइल चुनें',
  prepareInStudio: 'डॉक्यूमेंट टूल्स में तैयार करें',
  yourPick: 'आपकी पसंद',
  selectedBadge: 'चुना गया',
  useSuggestion: 'सुझाव इस्तेमाल करें',
  nothingSuggested: 'कोई सुझाव नहीं।',
  itAccepts: (what) => `यह ${what} लेता है।`,

  fillFields: (n) => `${n} बॉक्स भरें`,
  attachDocs: (n) => `${n} दस्तावेज़ जोड़ें`,
  fillAndAttach: (f, d) => `${f} बॉक्स भरें और ${d} फ़ाइल जोड़ें`,
  filling: 'भर रहे हैं…',
  fillingAttaching: 'भर रहे हैं और जोड़ रहे हैं…',
  fitting: 'फ़ाइलें पोर्टल के हिसाब से बना रहे हैं…',
  fillNote: 'कुछ भी सबमिट नहीं होता। फ़ॉर्म जाँचकर सबमिट आप दबाएँ।',

  doneTitle: 'फ़ॉर्म भर गया',
  doneSub: (filled, total) => `${total} में से ${filled} बॉक्स भरे गए`,
  filled: 'भरे गए',
  skipped: 'छोड़े गए',
  failed: 'नहीं भरे',
  nextStepsTitle: 'अब पोर्टल पर',
  nextCheck: 'भरे गए सभी बॉक्स जाँचें',
  nextCaptcha: 'कैप्चा या ओटीपी खुद भरें',
  nextSubmit: 'पोर्टल का सबमिट बटन खुद दबाएँ',
  skippedList: 'छोड़े गए',
  failedList: 'इन्हें खुद भरें',
  refillSkipped: (n) => `छोड़े गए ${n} बॉक्स फिर से भरें`,
  refilling: 'फिर से भर रहे हैं…',
  stageDone: (n) => `पेज ${n} पूरा। पोर्टल पर Save & Next दबाने के बाद, अगला पेज यहाँ पढ़ें।`,
  readNextPage: (n) => `पेज ${n} पढ़ें`,
  appLinked: (id) => `आवेदन #${id}`,
  view: 'देखें',
  roamingNoApp:
    'यह ग्राहक दूसरे केंद्र पर पंजीकृत है, इसलिए आवेदन यहाँ सहेजा नहीं जा सकता। पोर्टल का रेफ़रेंस नंबर नोट कर लें।',
  saveApplication: 'आवेदन के रूप में सहेजें',
  backToReview: 'वापस जाँच पर',
  report: 'इस फ़ॉर्म में समस्या बताएँ',
  reported: 'रिपोर्ट हो गई — धन्यवाद',

  vault: {
    title: 'ग्राहक वॉल्ट',
    slotTitle: 'इस बॉक्स के लिए फ़ाइल चुनें',
    fileCount: (n) => `${n} फ़ाइलें सहेजी गईं`,
    opening: 'वॉल्ट खुल रहा है…',
    search: 'फ़ाइल खोजें',
    searchLabel: 'इस ग्राहक की फ़ाइलें खोजें',
    groupsLabel: 'फ़ाइलों के समूह',
    groups: {
      all: 'सभी',
      identity: 'पहचान और पता',
      education: 'शिक्षा',
      media: 'फ़ोटो और हस्ताक्षर',
      other: 'अन्य',
    },
    docTypes: {
      aadhaar_like: 'आधार जैसा पहचान पत्र',
      pan: 'पैन कार्ड',
      voter_id: 'वोटर आईडी',
      marksheet_10: 'कक्षा 10 की मार्कशीट',
      marksheet_12: 'कक्षा 12 की मार्कशीट',
      marksheet_graduation: 'स्नातक की मार्कशीट',
      caste_certificate: 'जाति प्रमाण पत्र',
      income_certificate: 'आय प्रमाण पत्र',
      residence_certificate: 'निवास प्रमाण पत्र',
      photo: 'फ़ोटो',
      signature: 'हस्ताक्षर',
      receipt: 'रसीद',
      application_pdf: 'आवेदन PDF',
      generic: 'अन्य दस्तावेज़',
      unknown: 'बिना श्रेणी',
    },
    toolTypes: { photo: 'तैयार फ़ोटो', signature: 'तैयार हस्ताक्षर', pdf: 'तैयार PDF' },
    documentFallback: 'दस्तावेज़',
    portalReady: 'पोर्टल के लिए तैयार',
    view: 'देखें',
    download: 'डाउनलोड',
    saved: 'सहेजा',
    useFile: 'यह फ़ाइल जोड़ें',
    selected: 'चुनी गई',
    clearPick: 'चुनाव हटाएँ',
    done: 'हो गया',
    close: 'बंद करें',
    viewFile: (name) => `${name} देखें`,
    takes: (formats) => `यह बॉक्स ${formats} लेता है`,
    takesOnly: (formats) => `यह बॉक्स केवल ${formats} लेता है`,
    wrongType: 'यह बॉक्स इस तरह की फ़ाइल नहीं लेता',
    wontTake: (n) => `${n} फ़ाइलें जो यह बॉक्स नहीं लेता`,
    noneFit:
      'सहेजी गई कोई भी फ़ाइल इस बॉक्स में नहीं लगती। नीचे आप उन्हें देख या डाउनलोड कर सकते हैं।',
    lockedError: 'यह ग्राहक दूसरे केंद्र पर पंजीकृत है। पहले उनसे अनुमति दिलवाएँ।',
    loadError: 'फ़ाइलें नहीं खुलीं। इंटरनेट जाँचें और फिर कोशिश करें।',
    emptyTitle: 'अभी कोई फ़ाइल नहीं है',
    emptyBody: 'डैशबोर्ड पर ग्राहक के दस्तावेज़ अपलोड करें, फिर वॉल्ट दोबारा खोलें।',
    noMatchTitle: 'कोई फ़ाइल नहीं मिली',
    noMatchBody: 'कोई और शब्द लिखें, या “सभी” दबाएँ।',
    note: 'फ़ाइल तभी जुड़ेगी जब आप “भरें” दबाएँगे। कुछ भी सबमिट नहीं होता।',
  },
};

const COPY: Record<Locale, Copy> = { en, hi };

export function copyFor(locale: string | null | undefined): Copy {
  return COPY[toLocale(locale)];
}

/** Saves the operator's language choice; the next GET_SESSION reports it. */
export async function saveLocale(locale: Locale): Promise<void> {
  await settingsStore.set({ locale });
}
