import { describe, expect, it } from 'vitest';
import {
  CHECKLIST_CATEGORIES,
  type ChecklistAssetScope,
  type ChecklistTemplate,
} from '../types';
import {
  CHECKLIST_STARTER_PRESETS,
  buildInitialResultsFromTemplate,
  findMatchingTemplateForPreset,
  parseChecklistItems,
  presetNeedsUpgrade,
  presetToTemplateDraft,
  serializeChecklistItems,
} from './checklists';

const VALID_CATEGORIES = new Set(CHECKLIST_CATEGORIES.map((c) => c.id));
const VALID_SCOPES = new Set<ChecklistAssetScope>(['all', 'vehicle', 'trailer']);

function makeTemplateFromPreset(
  presetKey: string,
  overrides: Partial<ChecklistTemplate> = {}
): ChecklistTemplate {
  const preset = CHECKLIST_STARTER_PRESETS.find((p) => p.key === presetKey);
  if (!preset) throw new Error(`Unknown preset key: ${presetKey}`);
  const draft = presetToTemplateDraft(preset);
  return {
    id: `tpl-${presetKey}`,
    householdId: 'hh-1',
    version: 1,
    syncStatus: 'synced',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...draft,
    ...overrides,
  };
}

describe('CHECKLIST_STARTER_PRESETS integrity and API bounds', () => {
  it('has unique keys, valid categories/scopes, unique item IDs, and lossless serialization', () => {
    const seenKeys = new Set<string>();

    for (const preset of CHECKLIST_STARTER_PRESETS) {
      expect(preset.key.trim().length).toBeGreaterThan(0);
      expect(seenKeys.has(preset.key)).toBe(false);
      seenKeys.add(preset.key);

      expect(preset.title.trim().length).toBeGreaterThan(0);
      expect(VALID_CATEGORIES.has(preset.category)).toBe(true);
      expect(VALID_SCOPES.has(preset.assetScope)).toBe(true);
      expect(preset.items.length).toBeGreaterThan(0);

      const seenItemIds = new Set<string>();
      for (const item of preset.items) {
        expect(item.id.trim().length).toBeGreaterThan(0);
        expect(seenItemIds.has(item.id)).toBe(false);
        seenItemIds.add(item.id);

        expect(item.label.trim().length).toBeGreaterThan(0);
        expect(item.label.trim().length).toBeLessThanOrEqual(160);
        if (item.section) expect(item.section.trim().length).toBeLessThanOrEqual(60);
        if (item.readingLabel) expect(item.readingLabel.trim().length).toBeLessThanOrEqual(40);
        if (item.readingUnit) expect(item.readingUnit.trim().length).toBeLessThanOrEqual(20);
        if (item.guidance) expect(item.guidance.trim().length).toBeLessThanOrEqual(240);
      }

      // Verify zero truncation or field loss across serialize -> parse round-trip
      const serialized = serializeChecklistItems(preset.items);
      const parsed = parseChecklistItems(serialized);
      expect(parsed).toEqual(preset.items);
    }
  });

  it('includes all four Escape travel trailer presets with trailer scope and manufacturer specs', () => {
    const escapeKeys = [
      'preset-escape-pre-travel-walkaround',
      'preset-fall-trailer-winterization',
      'preset-spring-trailer-prep',
      'preset-escape-periodic-inspection',
    ];

    const byKey = new Map(CHECKLIST_STARTER_PRESETS.map((p) => [p.key, p]));
    for (const key of escapeKeys) {
      const preset = byKey.get(key);
      expect(preset).toBeDefined();
      expect(preset!.assetScope).toBe('trailer');
    }

    const preTravel = byKey.get('preset-escape-pre-travel-walkaround')!;
    expect(preTravel.category).toBe('pre_trip');
    const preTravelText = preTravel.items.map((i) => `${i.label} ${i.guidance || ''}`).join(' ');
    expect(preTravelText).toContain('95–115 ft-lb');
    expect(preTravelText).toContain('100 km/h');
    expect(preTravelText).toContain('CRITICAL:');
    expect(preTravelText).toContain('7-way');

    const fallWinter = byKey.get('preset-fall-trailer-winterization')!;
    expect(fallWinter.category).toBe('seasonal');
    expect(fallWinter.dueMonth).toBe(10);
    expect(fallWinter.intervalMonths).toBe(12);
    const fallText = fallWinter.items.map((i) => `${i.label} ${i.guidance || ''}`).join(' ');
    expect(fallText).toContain('50 PSI');
    expect(fallText).toContain('DANGER:');
    expect(fallText).toContain('propylene glycol');

    const springPrep = byKey.get('preset-spring-trailer-prep')!;
    expect(springPrep.category).toBe('seasonal');
    expect(springPrep.dueMonth).toBe(4);
    expect(springPrep.intervalMonths).toBe(12);
    const springText = springPrep.items.map((i) => `${i.label} ${i.guidance || ''}`).join(' ');
    expect(springText).toContain('½ cup');
    expect(springText).toContain('H2 gas');
    expect(springText).toContain('95–115 ft-lb');

    const periodic = byKey.get('preset-escape-periodic-inspection')!;
    expect(periodic.category).toBe('maintenance');
    expect(periodic.intervalMonths).toBe(6);
    expect(periodic.intervalKm).toBe(5000);
    const periodicText = periodic.items.map((i) => `${i.label} ${i.guidance || ''}`).join(' ');
    expect(periodicText).toContain('11" W.C.');
    expect(periodicText).toContain('Steady ON');
    expect(periodicText).toContain('1 Flash');
    expect(periodicText).toContain('2 Flashes');
    expect(periodicText).toContain('3 Flashes');
    expect(periodicText).toContain('35 in²');
  });

  it('preserves existing non-trailer vehicle presets untouched', () => {
    const byKey = new Map(CHECKLIST_STARTER_PRESETS.map((p) => [p.key, p]));

    const preTrip = byKey.get('preset-pre-trip-walkaround');
    expect(preTrip?.assetScope).toBe('all');
    expect(preTrip?.items.length).toBe(8);

    const battery = byKey.get('preset-battery-health-check');
    expect(battery?.assetScope).toBe('all');
    expect(battery?.intervalMonths).toBe(6);
    expect(battery?.items.length).toBe(6);

    const winterVeh = byKey.get('preset-winter-vehicle-prep');
    expect(winterVeh?.assetScope).toBe('vehicle');
    expect(winterVeh?.dueMonth).toBe(11);
    expect(winterVeh?.items.length).toBe(6);
  });
});

describe('preset matching, in-place upgrade detection, and run initialization', () => {
  it('matches previously seeded legacy titles so existing runs stay linked on upgrade', () => {
    const fallPreset = CHECKLIST_STARTER_PRESETS.find(
      (p) => p.key === 'preset-fall-trailer-winterization'
    )!;
    const springPreset = CHECKLIST_STARTER_PRESETS.find(
      (p) => p.key === 'preset-spring-trailer-prep'
    )!;

    const legacyFallTemplate: ChecklistTemplate = {
      id: 'existing-fall-id',
      householdId: 'hh-1',
      title: 'Fall Trailer Winterization',
      category: 'seasonal',
      assetScope: 'trailer',
      vehicleId: 'veh-escape',
      intervalMonths: 12,
      dueMonth: 10,
      itemsJson: serializeChecklistItems([
        { id: 'w-1', section: 'Plumbing', label: 'Old winterization step' },
      ]),
      isPreset: true,
      version: 2,
      syncStatus: 'synced',
      createdAt: '2025-10-01T00:00:00.000Z',
      updatedAt: '2025-10-01T00:00:00.000Z',
    };

    const legacySpringTemplate: ChecklistTemplate = {
      id: 'existing-spring-id',
      householdId: 'hh-1',
      title: 'Spring Trailer De-Winterization & Shakedown',
      category: 'seasonal',
      assetScope: 'trailer',
      intervalMonths: 12,
      dueMonth: 4,
      itemsJson: serializeChecklistItems([
        { id: 'sp-1', section: 'Plumbing', label: 'Old spring step' },
      ]),
      isPreset: true,
      version: 1,
      syncStatus: 'synced',
      createdAt: '2025-04-01T00:00:00.000Z',
      updatedAt: '2025-04-01T00:00:00.000Z',
    };

    const matchedFall = findMatchingTemplateForPreset(fallPreset, [
      legacyFallTemplate,
      legacySpringTemplate,
    ]);
    expect(matchedFall?.id).toBe('existing-fall-id');
    expect(presetNeedsUpgrade(fallPreset, matchedFall!)).toBe(true);

    const matchedSpring = findMatchingTemplateForPreset(springPreset, [
      legacyFallTemplate,
      legacySpringTemplate,
    ]);
    expect(matchedSpring?.id).toBe('existing-spring-id');
    expect(presetNeedsUpgrade(springPreset, matchedSpring!)).toBe(true);
  });

  it('reports presetNeedsUpgrade as false when a template matches the canonical preset', () => {
    const preset = CHECKLIST_STARTER_PRESETS.find(
      (p) => p.key === 'preset-escape-periodic-inspection'
    )!;
    const upToDate = makeTemplateFromPreset(preset.key, { vehicleId: 'veh-escape' });

    expect(findMatchingTemplateForPreset(preset, [upToDate])?.id).toBe(upToDate.id);
    expect(presetNeedsUpgrade(preset, upToDate)).toBe(false);
  });

  it('copies step guidance into newly started checklist run items', () => {
    const template = makeTemplateFromPreset('preset-escape-pre-travel-walkaround');
    const results = buildInitialResultsFromTemplate(template);

    expect(results.length).toBe(10);
    expect(results.every((r) => r.status === 'pending')).toBe(true);
    const breakawayStep = results.find((r) => r.itemId === 'ep-3');
    expect(breakawayStep?.guidance).toMatch(/^CRITICAL:/);
  });
});
