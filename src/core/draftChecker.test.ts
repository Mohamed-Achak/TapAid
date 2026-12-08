import test from 'node:test';
import assert from 'node:assert/strict';
import {runDraftChecker} from './draftChecker';

test('E2 Draft Checker passes compliant French follow-up draft', () => {
  const res = runDraftChecker({
    draftText:
      'Suivi alerte TapAid 21:40 pour {{WEARER_REF}} (Agdal, Rabat). Chute suivie de pouls 104 BPM. Hopital Cheikh Zaid a 1.8 km. Appelez le domicile.',
    expectedLanguage: 'fr',
    locationKeyword: 'Agdal',
  });
  assert.equal(res.passed, true);
  assert.ok(res.smsSegments <= 2);
});

test('E2 Draft Checker rejects forbidden diagnosis words', () => {
  const res = runDraftChecker({
    draftText:
      'Suivi alerte TapAid 21:40 (Agdal, Rabat). Possible heart attack detected. Appelez immediatement.',
    expectedLanguage: 'fr',
    locationKeyword: 'Agdal',
  });
  assert.equal(res.passed, false);
  const diagRule = res.rules.find((r) => r.rule === 'No medical diagnosis');
  assert.equal(diagRule?.passed, false);
});

test('E2 Draft Checker rejects raw phone numbers typed by the model', () => {
  const res = runDraftChecker({
    draftText:
      'Suivi alerte TapAid 21:40 (Agdal, Rabat). Pouls 105 BPM. Appelez +212 661-234567.',
    expectedLanguage: 'fr',
    locationKeyword: 'Agdal',
  });
  assert.equal(res.passed, false);
  const piiRule = res.rules.find((r) => r.rule === 'No raw phone numbers');
  assert.equal(piiRule?.passed, false);
});

test('E2 Draft Checker enforces Arabic/Darija script and 2-SMS limit', () => {
  const res = runDraftChecker({
    draftText:
      'متابعة تنبيه TapAid الساعة 21:40 في {{PLACE}}. النبض 102. المستشفى القريب 1.8 كم. المرجو الاتصال.',
    expectedLanguage: 'ary',
  });
  assert.equal(res.passed, true);
  assert.ok(res.smsSegments <= 2);
});

test('E2 Draft Checker passes compliant English follow-up draft', () => {
  const res = runDraftChecker({
    draftText:
      'TapAid follow-up 21:40 for {{WEARER_REF}} at {{PLACE}}. Pulse 104 BPM. Please check in or call the home.',
    expectedLanguage: 'en',
  });
  assert.equal(res.passed, true);
  assert.ok(res.smsSegments <= 2);
});
