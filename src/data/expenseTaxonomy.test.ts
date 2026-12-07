import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAINTENANCE_SUBCATEGORY,
  INSURANCE_SUBCATEGORIES,
  MAINTENANCE_SYSTEMS,
  OPERATING_SUBCATEGORIES,
  TRAILER_MAINTENANCE_SYSTEMS,
  TRAILER_OPERATING_SUBCATEGORIES,
  WHEEL_POSITIONS,
  extractPositionsFromText,
  formatExpenseSubCategoryDisplay,
  formatMaintenanceSubCategory,
  formatPositionTag,
  getDefaultSubCategoryForType,
  getMaintenanceFlatSubCategories,
  getMaintenanceSystemsForAsset,
  getOperatingSubCategoriesForAsset,
  isAxlePresetActive,
  isPositionSensitiveComponent,
  isValidSubCategoryForType,
  normalizeWheelPositions,
  parseMaintenanceSubCategory,
  resolveNonFuelSubCategory,
  toggleAxlePreset,
  toggleCornerPosition,
} from './expenseTaxonomy';
import type { WheelPosition } from '../types';

describe('expenseTaxonomy', () => {
  it('keeps insurance and operating sub-categories mutually exclusive', () => {
    const insSet = new Set<string>(INSURANCE_SUBCATEGORIES);
    for (const op of OPERATING_SUBCATEGORIES) {
      expect(insSet.has(op)).toBe(false);
    }
    expect(INSURANCE_SUBCATEGORIES).toEqual([
      'Auto / Trailer Insurance',
      'Registration / Plates',
      'Roadside Assistance',
      'Extended Warranty',
    ]);
    expect(OPERATING_SUBCATEGORIES).toEqual([
      'Parking & Tolls',
      'Car Wash & Detailing',
      'Accessories & Upgrades',
      'Camping / Ferry / Permits',
      'Recovery & Gear',
      'Other Operating',
    ]);
  });

  it('defines all 7 maintenance systems and 46 structured components', () => {
    expect(MAINTENANCE_SYSTEMS.map((s) => s.label)).toEqual([
      'Brakes',
      'Engine & Drivetrain',
      'Tires & Wheels',
      'Suspension & Steering',
      'Electrical & Battery',
      'Body, Glass & Canopy',
      'Scheduled Service & Inspection',
    ]);
    const totalComponents = MAINTENANCE_SYSTEMS.reduce(
      (sum, sys) => sum + sys.components.length,
      0
    );
    expect(totalComponents).toBe(46);
    expect(getMaintenanceFlatSubCategories()).toHaveLength(46);
  });

  it('marks position-sensitive components accurately', () => {
    expect(isPositionSensitiveComponent('Brakes', 'Brake Pads')).toBe(true);
    expect(isPositionSensitiveComponent('Brakes', 'Brake Rotors / Drums')).toBe(true);
    expect(isPositionSensitiveComponent('Brakes', 'Brake Calipers')).toBe(true);
    expect(isPositionSensitiveComponent('Brakes', 'Brake Lines / Hoses')).toBe(true);
    expect(isPositionSensitiveComponent('Brakes', 'Parking Brake / Shoes / Cable')).toBe(true);
    expect(isPositionSensitiveComponent('Brakes', 'Brake Fluid Flush')).toBe(false);

    expect(isPositionSensitiveComponent('Tires & Wheels', 'Flat Repair / Patch')).toBe(true);
    expect(isPositionSensitiveComponent('Tires & Wheels', 'Wheel Bearings / Hubs')).toBe(true);
    expect(isPositionSensitiveComponent('Tires & Wheels', 'TPMS Sensor')).toBe(true);
    expect(isPositionSensitiveComponent('Tires & Wheels', 'Wheel Alignment')).toBe(false);

    expect(isPositionSensitiveComponent('Suspension & Steering', 'Shocks / Struts')).toBe(true);
    expect(
      isPositionSensitiveComponent('Suspension & Steering', 'Springs / Helper Springs')
    ).toBe(true);
    expect(
      isPositionSensitiveComponent('Suspension & Steering', 'Control Arms / Ball Joints')
    ).toBe(true);
    expect(
      isPositionSensitiveComponent('Suspension & Steering', 'Tie Rods / Steering Rack')
    ).toBe(true);
    expect(isPositionSensitiveComponent('Engine & Drivetrain', 'Engine Oil & Filter')).toBe(false);
  });

  it('normalizes and toggles corner and axle position presets cleanly', () => {
    expect(normalizeWheelPositions(['RR', 'FL', 'FL', 'INVALID'])).toEqual(['FL', 'RR']);

    let state: WheelPosition[] = [];
    state = toggleAxlePreset(state, 'front');
    expect(state).toEqual(['FL', 'FR']);
    expect(isAxlePresetActive(state, 'front')).toBe(true);
    expect(isAxlePresetActive(state, 'rear')).toBe(false);
    expect(formatPositionTag(state)).toBe('Front: FL, FR');

    state = toggleAxlePreset(state, 'rear');
    expect(state).toEqual(['FL', 'FR', 'RL', 'RR']);
    expect(isAxlePresetActive(state, 'all4')).toBe(true);
    expect(formatPositionTag(state)).toBe('All 4');

    state = toggleAxlePreset(state, 'all4');
    expect(state).toEqual([]);

    state = toggleCornerPosition(state, 'FR');
    expect(state).toEqual(['FR']);
    expect(formatPositionTag(state)).toBe('FR');

    state = toggleCornerPosition(state, 'RL');
    expect(state).toEqual(['FR', 'RL']);
    expect(formatPositionTag(state)).toBe('FR, RL');

    state = toggleCornerPosition(state, 'FR');
    expect(state).toEqual(['RL']);
  });

  it('keeps every formatted maintenance subCategory <= 60 chars and round-trips losslessly', () => {
    const positionCombos: WheelPosition[][] = [
      [],
      ['FR'],
      ['FL', 'FR'],
      ['RL', 'RR'],
      ['FL', 'RL'],
      [...WHEEL_POSITIONS],
    ];

    for (const sys of MAINTENANCE_SYSTEMS) {
      for (const comp of sys.components) {
        const combosToTest = comp.supportsPositions ? positionCombos : [[]];
        for (const combo of combosToTest) {
          const formatted = formatMaintenanceSubCategory(sys.label, comp.label, combo);
          expect(formatted.length).toBeLessThanOrEqual(60);

          const parsed = parseMaintenanceSubCategory(formatted);
          expect(parsed.isLegacy).toBe(false);
          expect(parsed.systemLabel).toBe(sys.label);
          expect(parsed.componentLabel).toBe(comp.label);
          expect(parsed.positions).toEqual(combo);

          const display = formatExpenseSubCategoryDisplay(formatted);
          expect(display.baseLabel).toBe(`${sys.label} · ${comp.label}`);
          expect(display.positions).toEqual(combo);
          expect(display.positionBadge).toBe(formatPositionTag(combo));
        }
      }
    }
  });

  it('preserves legacy flat maintenance, insurance, and operating strings without corruption', () => {
    const legacyBrakes = parseMaintenanceSubCategory('Brakes');
    expect(legacyBrakes.isLegacy).toBe(true);
    expect(legacyBrakes.legacyLabel).toBe('Brakes');
    expect(legacyBrakes.systemLabel).toBe('Brakes');
    expect(legacyBrakes.componentLabel).toBe('Brake Pads');

    const legacyCustom = parseMaintenanceSubCategory('Custom Fabrication');
    expect(legacyCustom.isLegacy).toBe(true);
    expect(legacyCustom.legacyLabel).toBe('Custom Fabrication');

    expect(resolveNonFuelSubCategory('maintenance', 'Oil Change')).toBe('Oil Change');
    expect(resolveNonFuelSubCategory('insurance', 'Registration/Licensing')).toBe(
      'Registration / Plates'
    );
    expect(resolveNonFuelSubCategory('operating', 'Parking/Tolls')).toBe('Parking & Tolls');
    expect(resolveNonFuelSubCategory('operating', 'Accessories/Upgrades')).toBe(
      'Accessories & Upgrades'
    );

    const legacyDisplay = formatExpenseSubCategoryDisplay('Brakes', ['FL', 'FR']);
    expect(legacyDisplay.baseLabel).toBe('Brakes');
    expect(legacyDisplay.positionBadge).toBe('Front: FL, FR');
  });

  it('extracts position tags and validates defaults per expense type', () => {
    expect(extractPositionsFromText('Brakes · Brake Pads (Front: FL, FR)')).toEqual({
      baseText: 'Brakes · Brake Pads',
      positions: ['FL', 'FR'],
      axleStyle: 'tandem',
    });
    expect(extractPositionsFromText('Tires · Wheel Bearings / Hubs (FR)')).toEqual({
      baseText: 'Tires · Wheel Bearings / Hubs',
      positions: ['FR'],
      axleStyle: 'tandem',
    });
    expect(extractPositionsFromText('Running Gear · Brake Magnets (Both)')).toEqual({
      baseText: 'Running Gear · Brake Magnets',
      positions: ['FL', 'FR'],
      axleStyle: 'single',
    });
    expect(extractPositionsFromText('Engine · Transmission Fluid (ATF)')).toEqual({
      baseText: 'Engine · Transmission Fluid (ATF)',
      positions: [],
    });

    expect(getDefaultSubCategoryForType('maintenance')).toBe(DEFAULT_MAINTENANCE_SUBCATEGORY);
    expect(getDefaultSubCategoryForType('insurance')).toBe('Auto / Trailer Insurance');
    expect(getDefaultSubCategoryForType('operating')).toBe('Parking & Tolls');
    expect(getDefaultSubCategoryForType('fuel')).toBe('');

    expect(isValidSubCategoryForType('insurance', 'Parking & Tolls')).toBe(false);
    expect(isValidSubCategoryForType('operating', 'Auto / Trailer Insurance')).toBe(false);
    expect(isValidSubCategoryForType('insurance', 'Auto / Trailer Insurance')).toBe(true);
    expect(isValidSubCategoryForType('operating', 'Parking & Tolls')).toBe(true);
  });

  it('branches maintenance and operating taxonomies for travel vs utility trailers and keeps all formatted strings <= 60 chars', () => {
    const travelTrailer = { vehicleType: 'trailer' as const, trailerType: 'travel' as const };
    const utilityTrailer = { vehicleType: 'trailer' as const, trailerType: 'utility' as const };

    const travelSystems = getMaintenanceSystemsForAsset(travelTrailer);
    const utilitySystems = getMaintenanceSystemsForAsset(utilityTrailer);

    expect(TRAILER_MAINTENANCE_SYSTEMS.length).toBeGreaterThanOrEqual(7);
    expect(travelSystems.map((s) => s.label)).toContain('Running Gear & Brakes');
    expect(travelSystems.map((s) => s.label)).toContain('Plumbing & Water');
    expect(travelSystems.map((s) => s.label)).toContain('Propane & Heating');
    expect(travelSystems.map((s) => s.label)).toContain('Electrical, Solar & Battery');
    expect(travelSystems.map((s) => s.label)).not.toContain('Engine & Drivetrain');

    // Utility trailers hide travel-trailer living systems
    expect(utilitySystems.map((s) => s.label)).toContain('Running Gear & Brakes');
    expect(utilitySystems.map((s) => s.label)).not.toContain('Plumbing & Water');
    expect(utilitySystems.map((s) => s.label)).not.toContain('Propane & Heating');
    expect(utilitySystems.map((s) => s.label)).not.toContain('Interior & Appliances');

    const travelOperating = getOperatingSubCategoriesForAsset(travelTrailer);
    const utilityOperating = getOperatingSubCategoriesForAsset(utilityTrailer);
    expect(travelOperating).toEqual(TRAILER_OPERATING_SUBCATEGORIES);
    expect(travelOperating).toContain('Camping / Site / Ferry Fees');
    expect(travelOperating).toContain('Propane Refills & Cylinders');
    expect(utilityOperating).toContain('Storage / Moorage / Winter Parking');

    expect(getDefaultSubCategoryForType('maintenance', travelTrailer)).toContain('Running Gear');
    expect(getDefaultSubCategoryForType('operating', travelTrailer)).toBe(
      'Trailer Accessories & Upgrades'
    );

    // Single-axle and tandem-axle position tag formatting + lossless round-trip for every trailer component
    expect(formatPositionTag(['FL'], { singleAxle: true })).toBe('Left');
    expect(formatPositionTag(['FR'], { singleAxle: true })).toBe('Right');
    expect(formatPositionTag(['FL', 'FR'], { singleAxle: true })).toBe('Both');
    expect(formatPositionTag(['FL', 'FR', 'RL', 'RR'], { singleAxle: false })).toBe('All 4');

    const trailerCombos: WheelPosition[][] = [
      [],
      ['FL'],
      ['FR'],
      ['FL', 'FR'],
      ['FL', 'FR', 'RL', 'RR'],
    ];

    for (const sys of travelSystems) {
      for (const comp of sys.components) {
        const combos = comp.supportsPositions ? trailerCombos : [[]];
        for (const combo of combos) {
          const formatted = formatMaintenanceSubCategory(
            sys.label,
            comp.label,
            combo,
            travelTrailer
          );
          expect(formatted.length).toBeLessThanOrEqual(60);

          const parsed = parseMaintenanceSubCategory(formatted, undefined, travelTrailer);
          expect(parsed.isLegacy).toBe(false);
          expect(parsed.systemLabel).toBe(sys.label);
          expect(parsed.componentLabel).toBe(comp.label);
          expect(parsed.positions).toEqual(combo);
        }
      }
    }
  });
});
