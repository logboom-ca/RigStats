import {
  MONTH_NAMES_SHORT,
  type ChecklistAssetScope,
  type ChecklistCategory,
  type ChecklistDueItem,
  type ChecklistDueState,
  type ChecklistRun,
  type ChecklistRunItemResult,
  type ChecklistTemplate,
  type ChecklistTemplateDraft,
  type ChecklistTemplateItem,
  type Expense,
  type IssueCategory,
  type TireEvent,
  type Vehicle,
} from '../types';
import { addMonthsToIsoDate, getLatestOdometer } from '../utils/calculations';

export interface ChecklistPresetSeed {
  key: string;
  title: string;
  legacyTitles?: string[];
  category: ChecklistCategory;
  assetScope: ChecklistAssetScope;
  intervalMonths?: number;
  intervalKm?: number;
  dueMonth?: number;
  description: string;
  items: ChecklistTemplateItem[];
}

export const CHECKLIST_STARTER_PRESETS: ChecklistPresetSeed[] = [
  {
    key: 'preset-escape-pre-travel-walkaround',
    title: 'Escape Pre-Travel & Towing Walkaround',
    category: 'pre_trip',
    assetScope: 'trailer',
    description:
      '2016 Escape Owner\'s Manual towing checklist: weight balance, 2" coupler, breakaway test before 7-way, 3-stage lug torque (95–115 ft-lb), alarms, and propane safety.',
    items: [
      {
        id: 'ep-1',
        section: 'Loading & Balance',
        label: 'Verify hitch weight (10–15%) & tank balance',
        guidance:
          'Keep hitch weight at 10–15% of loaded trailer. Fresh tank must be completely full or completely empty (avoid partial sloshing). Black & gray tanks empty; heavy cargo stowed low near/forward of axle.',
      },
      {
        id: 'ep-2',
        section: 'Hitch & Coupler',
        label: 'Seat 2" coupler, lock latch pin & cross safety chains',
        guidance:
          'Confirm 2" ball is fully seated and coupler latch is locked with pin/bolt. Cross safety chains under tongue to tow vehicle frame (never to hitch ball or removable parts) with turn slack and no dragging.',
      },
      {
        id: 'ep-3',
        section: 'Hitch & Coupler',
        label: 'Test breakaway switch BEFORE connecting 7-way cord',
        guidance:
          'CRITICAL: Disconnect 7-way first to protect brake controller. Attach steel lanyard to permanent frame (never ball), pull pin, pull forward gently to verify brakes lock, then reinsert pin immediately.',
      },
      {
        id: 'ep-4',
        section: 'Electrical & Brakes',
        label: 'Connect 7-way plug, test lights & brake controller',
        readingLabel: 'Brake gain',
        guidance:
          'Clean & seat 7-way cord; verify brake lights, turn signals, hazards, running lights, and electric brakes operate in sync. Confirm tow vehicle brake controller gain leads trailer braking slightly.',
      },
      {
        id: 'ep-5',
        section: 'Electrical & Brakes',
        label: 'Turn battery disconnect ON & stow 30A shore cord',
        guidance:
          'Turn battery disconnect switch ON so tow vehicle charges trailer battery in transit. Confirm all appliances and main breaker were turned OFF before unplugging 30A shore cord; stow all park hookups.',
      },
      {
        id: 'ep-6',
        section: 'Tires & Torque',
        label: 'Check cold tire PSI (incl. spare) & tread depth',
        readingLabel: 'Cold PSI',
        readingUnit: 'PSI',
        guidance:
          'Measure cold PSI (untowed ≥3 hrs) against Canada Transport Label / sidewall. Inspect for cracks, debris, and min 1/16" tread. Reminder: ST trailer tires are speed-restricted to max 100 km/h.',
      },
      {
        id: 'ep-7',
        section: 'Tires & Torque',
        label: 'Torque all wheel lug nuts in 3 stages (95–115 ft-lb)',
        readingLabel: 'Lug torque',
        readingUnit: 'ft-lb',
        guidance:
          'Use 13/16" socket in 5-lug star pattern (1→2→3→4→5): Stage 1: 20–25 ft-lb → Stage 2: 50–60 ft-lb → Stage 3: 95–115 ft-lb. After any wheel reinstall, re-torque at 10, 25, and 50 miles.',
      },
      {
        id: 'ep-8',
        section: 'Exterior Stowage',
        label: 'Retract stabilizer jacks, step, awning & lock hatches',
        guidance:
          'Fully retract rear stabilizer jacks ("up"), stow entry step, confirm patio awning is retracted & locked, lock all exterior baggage doors/hatches, and verify sewer termination cap is secured.',
      },
      {
        id: 'ep-9',
        section: 'Interior & Safety Alarms',
        label: 'Secure interior & test LP, CO/smoke & GFCI alarms',
        guidance:
          'Close/latch roof vents, windows, doors & dinette; keep red-lever exit window & door Class B/C extinguisher clear. Test LP detector (12V on ≥60s), CO/smoke alarm (hold ≤20s), and GFCI (TEST→RESET).',
      },
      {
        id: 'ep-10',
        section: 'Propane Safety',
        label: 'Confirm propane refueling safety shutoff plan',
        guidance:
          'CRITICAL: Extinguish all pilot lights and shut off all propane appliances before pulling into any fuel station to refuel the tow vehicle.',
      },
    ],
  },
  {
    key: 'preset-fall-trailer-winterization',
    title: 'Escape Fall Winterization & Storage',
    legacyTitles: ['Fall Trailer Winterization'],
    category: 'seasonal',
    assetScope: 'trailer',
    intervalMonths: 12,
    dueMonth: 10,
    description:
      '2016 Escape & Camco winterization: optional bleach sanitize, heater bypass, ≤50 PSI blow-out, -50 RV antifreeze (highest to lowest), P-traps, battery & seals.',
    items: [
      {
        id: 'w-1',
        section: 'Plumbing Prep & Draining',
        label: 'Pre-winterization bleach sanitize (recommended)',
        guidance:
          'Optional pre-storage sanitize: add ½ cup fresh 5% bleach for 30-gal tank, soak overnight, and flush thoroughly so moist empty tanks/lines do not grow biofilms or Pseudomonas slime over winter.',
      },
      {
        id: 'w-2',
        section: 'Plumbing Prep & Draining',
        label: 'Shut OFF water heater power/propane & disconnect city water',
        guidance:
          'CRITICAL: Turn OFF water heater electric switch/breaker and propane supply; confirm pilot is NOT lit before draining. Disconnect outside city water hose.',
      },
      {
        id: 'w-3',
        section: 'Plumbing Prep & Draining',
        label: 'Drain fresh water tank, then black & gray holding tanks',
        guidance:
          'Drain fresh tank via low-point drain. Dump black tank first and flush, then dump gray tank so gray water rinses the sewer hose. Clean/store sewer hoses and replace bumper end caps.',
      },
      {
        id: 'w-4',
        section: 'Plumbing Prep & Draining',
        label: 'Set water heater to BYPASS & remove water filters',
        guidance:
          'Turn rear water heater bypass valves to BYPASS position (saves 6–8 gal of antifreeze). Bypass or remove any in-line or under-sink water filtration cartridges.',
      },
      {
        id: 'w-5',
        section: 'Plumbing & Antifreeze',
        label: 'Drain lines & optional oilless air blow-out (max 50 PSI)',
        guidance:
          'Open low-point drains/petcock, open all taps, flush toilet & run 12V pump 30s. Optional dry prep: attach Blow Out Plug to city inlet with oilless compressor at MAX 50 PSI until dry. Close all taps/drains.',
      },
      {
        id: 'w-6',
        section: 'Plumbing & Antifreeze',
        label: 'Pump undiluted RV antifreeze from highest to lowest fixture',
        readingLabel: 'Antifreeze used',
        readingUnit: 'gal',
        guidance:
          'DANGER: NEVER use automotive (ethylene glycol) antifreeze. Pump 2–4 gal undiluted propylene glycol (-50): Kitchen HOT until dark pink→COLD→Bath Hot/Cold→Shower→Toilet→Outdoor shower. Leave in lines.',
      },
      {
        id: 'w-7',
        section: 'Plumbing & Antifreeze',
        label: 'Pour RV antifreeze into all P-traps & black tank',
        guidance:
          'Pour at least 2 pints (1 qt) of RV antifreeze into every sink and shower P-trap. Flush toilet until pink, then pour ~1 gallon down the toilet into the black holding tank.',
      },
      {
        id: 'w-8',
        section: 'Plumbing & Antifreeze',
        label: 'Drain water heater LAST & leave plug/anode open',
        guidance:
          'Open exterior water heater panel, relieve pressure valve, and remove drain plug / anode rod (7/8" or 15/16" socket). Leave drain plug/valve open (tank dry) for winter storage.',
      },
      {
        id: 'w-9',
        section: 'Propane, Electrical & Alarms',
        label: 'Close propane & appliance valves, breakers OFF, remove alarm batteries',
        guidance:
          'Close propane tank service valves and all appliance valves (range, fridge, furnace, water heater). Turn OFF all 120V breakers, stow shore cord, and remove smoke detector batteries.',
      },
      {
        id: 'w-10',
        section: 'Propane, Electrical & Alarms',
        label: 'Charge 12V/AGM battery to 100%, top cells & disconnect',
        readingLabel: 'Battery voltage',
        readingUnit: 'V',
        guidance:
          'Disconnect cables; if flooded lead-acid, top cells with distilled water ONLY (never tap). Clean terminals & fully charge (discharged batteries freeze). Recharge every 2–4 weeks or store indoors.',
      },
      {
        id: 'w-11',
        section: 'Interior & Moisture Control',
        label: 'Clear food, prop fridge open & ventilate interior',
        guidance:
          'Remove perishables, clean appliances, defrost/dry fridge, prop door open with door stay & add baking soda. Leave cabinets/drawers ajar, crack Maxx Fan/roof vent (rain-protected), add dehumidifier if >60% RH.',
      },
      {
        id: 'w-12',
        section: 'Exterior, Awning & Stabilization',
        label: 'Inspect seals, wax gel coat, clean awning & chock wheels',
        readingLabel: 'Cold PSI',
        readingUnit: 'PSI',
        guidance:
          'Inspect roof/vent/A/C/window seals & recaulk. Wash/wax gel coat in shade (avoid furnace/fridge vents). Clean awning with RV cleaner (no dish detergent) & dry fully. Inflate tires, chock & stabilize.',
      },
    ],
  },
  {
    key: 'preset-spring-trailer-prep',
    title: 'Escape Spring De-Winterization & Fresh Water Sanitization',
    legacyTitles: ['Spring Trailer De-Winterization & Shakedown'],
    category: 'seasonal',
    assetScope: 'trailer',
    intervalMonths: 12,
    dueMonth: 4,
    description:
      '2016 Escape & Bob Klassen sanitization: water heater lockout, antifreeze flush, hydrogen vent, ½-cup bleach soak, alarm/GFCI startup, lug torque & vent clearing.',
    items: [
      {
        id: 'sp-1',
        section: 'Water Heater Safety & Flush',
        label: 'Verify water heater lockout (electric & propane OFF)',
        guidance:
          'CRITICAL: Do NOT turn on water heater (electric breaker or propane) until antifreeze is completely flushed, bypass is set to Normal Flow, and tank is 100% full.',
      },
      {
        id: 'sp-2',
        section: 'Water Heater Safety & Flush',
        label: 'Flush RV antifreeze from fresh tank & all cold/hot lines',
        guidance:
          'Drain fresh tank. Using a well-flushed potable RV hose (no stagnant hose water), fill fresh tank, turn pump ON, and run cold then hot on every tap, shower & toilet until clear. Empty all tanks.',
      },
      {
        id: 'sp-3',
        section: 'Water Heater Safety & Flush',
        label: 'Restore water heater bypass to NORMAL & vent hydrogen gas',
        guidance:
          'Reinstall drain plug/anode (3–5 wraps Teflon tape), set bypass to Normal Flow & run kitchen HOT tap until steady. If unused ≥2 wks, vent hot tap several min with NO flames/smoking/switches (H2 gas).',
      },
      {
        id: 'sp-4',
        section: 'Fresh Water Sanitization',
        label: 'Mix fresh 5% bleach solution (½ cup / 30 gal) & fill tank',
        guidance:
          'Keep water heater in Normal Flow (NOT bypassed). Use fresh ~5% household bleach (not old/heat-stored). Mix ¼ cup per 15 gal (½ cup for Escape\'s 30-gal tank) in 1–5 gal water, add to tank & fill full.',
      },
      {
        id: 'sp-5',
        section: 'Fresh Water Sanitization',
        label: 'Circulate sanitizer, soak ≥4 hrs/overnight, flush & install filter',
        guidance:
          'Pump through every hot & cold tap until chlorine odor is clear; close taps. Soak ≥4 hrs (manual) or overnight (biofilm best practice). Drain & flush with potable water until odor-free; install filter AFTER.',
      },
      {
        id: 'sp-6',
        section: 'Electrical & Safety Alarms',
        label: 'Reinstall charged battery, fresh alarm batteries & test GFCI',
        readingLabel: 'Resting voltage',
        readingUnit: 'V',
        guidance:
          'Install fully charged battery with clean, tight terminals. Install fresh smoke/CO alarm batteries; test LP gas detector (after 60s power-up), CO/smoke alarm, and GFCI receptacle.',
      },
      {
        id: 'sp-7',
        section: 'Running Gear, Awning & Vents',
        label: 'Check cold tires, torque lugs (95–115 ft-lb), awning & exterior vents',
        readingLabel: 'Lug torque',
        readingUnit: 'ft-lb',
        guidance:
          'Check cold tire PSI (incl. spare) & torque lugs (95–115 ft-lb, 13/16" socket, star pattern). Tighten awning top/bottom brackets & silicone-lube moving arms. Clear nests/webs from fridge & water heater vents.',
      },
    ],
  },
  {
    key: 'preset-escape-periodic-inspection',
    title: 'Escape Periodic Maintenance, Propane & Atwood Furnace Inspection',
    category: 'maintenance',
    assetScope: 'trailer',
    intervalMonths: 6,
    intervalKm: 5000,
    description:
      'Semi-annual / 5,000 km Escape maintenance: wheel bearings, electric brakes, coupler/frame, seals, annual propane leak check, and Atwood 7900-II / 8000-II furnace.',
    items: [
      {
        id: 'em-1',
        section: 'Running Gear & Brakes',
        label: 'Repack wheel bearings & inspect hubs/seals (5,000 km / 12 mo)',
        guidance:
          'Repack wheel bearings (or pump EZ-Lube zerk until fresh grease appears) every 5,000 km or 12 months. Inspect hubs, grease seals, axle mounts, and suspension hardware.',
      },
      {
        id: 'em-2',
        section: 'Running Gear & Brakes',
        label: 'Inspect & adjust electric brakes (500 km, then 3–5k km / 90d)',
        guidance:
          'Inspect drums, magnets (must move freely on mounts), shoe linings, and wiring at first 500 km then every 3,000–5,000 km or 90 days. Always adjust both brakes on the same axle together.',
      },
      {
        id: 'em-3',
        section: 'Running Gear & Brakes',
        label: 'Grease coupler, inspect chains & touch up frame (monthly / 1k km)',
        guidance:
          'Clean & lubricate hitch coupler ball socket and clamp with wheel bearing grease. Inspect safety chains & hitch hardware; rinse undercarriage/wheel wells and touch up chassis rust with rustproof enamel.',
      },
      {
        id: 'em-4',
        section: 'Exterior Seals & Body',
        label: 'Inspect all seals, vacuum window weep holes & wax gel coat (6 mo)',
        guidance:
          'Check roof, vent, window & door sealants for cracks, voids, or shrinkage (reseal with matching sealant). Vacuum window weep holes, lube latches/hinges/locks (light oil/graphite), wash & wax gel coat.',
      },
      {
        id: 'em-5',
        section: 'Propane & Exterior Vents',
        label: 'Annual LP leak check, regulator vent & Type 1 fittings',
        guidance:
          'DANGER: Test LP lines/fittings with leak-test solution ONLY (never open flame). Confirm regulator vent faces downward, cover intact & screen clear (toothbrush). Type 1 green nut hand-tight only; max 80% fill.',
      },
      {
        id: 'em-6',
        section: 'Propane & Exterior Vents',
        label: 'Inspect water heater burner for soot & clear fridge vents',
        guidance:
          'CRITICAL: Check water heater exterior screen & burner for debris or soot—if soot is present, shut down immediately and service. Clear refrigerator exterior vents and softly brush rear cooling coils.',
      },
      {
        id: 'em-7',
        section: 'Atwood 7900-II / 8000-II Furnace',
        label: 'Check furnace return air (≥35 in²) & exterior vent cap seal',
        guidance:
          'Keep return air grille (min 35 in²) & ducts unobstructed; never store items in furnace cabinet. Clear vent cap/intake of nests; seal top & sides for CO safety while leaving bottom flange unsealed for drainage.',
      },
      {
        id: 'em-8',
        section: 'Atwood 7900-II / 8000-II Furnace',
        label: 'Verify 12V DC supply & LP manifold pressure (11" W.C.)',
        readingLabel: 'Manifold pressure',
        readingUnit: 'in W.C.',
        guidance:
          '12V DC negative ground ONLY—never test furnace with a battery charger or 120V AC. Operating manifold pressure is 11" W.C. (system supply 10–14" W.C. under full appliance load).',
      },
      {
        id: 'em-9',
        section: 'Atwood 7900-II / 8000-II Furnace',
        label: 'Run furnace ignition test & verify Atwood DSI LED fault codes',
        guidance:
          'Atwood DSI LED codes: Steady ON = Circuit Board Failure · 1 Flash (3s pause) = Limit Switch / Airflow (check blocked ducts/return air) · 2 Flashes = Flame Sense Fault · 3 Flashes = Ignition Lockout (LP/air).',
      },
    ],
  },
  {
    key: 'preset-pre-trip-walkaround',
    title: 'Pre-Trip Walkaround & Hitch Check',
    category: 'pre_trip',
    assetScope: 'all',
    description:
      'Quick safety walkaround before highway travel or towing: tires, lights, fluids, coupler latch, breakaway cable, and brake controller test.',
    items: [
      {
        id: 'pt-1',
        section: 'Tires & Torque',
        label: 'Check cold tire pressures on all corners plus spare',
        readingLabel: 'Tire PSI',
        readingUnit: 'PSI',
      },
      {
        id: 'pt-2',
        section: 'Tires & Torque',
        label: 'Visual check for sidewall bulges, nails, and lug nut tightness',
      },
      {
        id: 'pt-3',
        section: 'Under Hood & Fluids',
        label: 'Check engine oil level, coolant reservoir, and windshield washer fluid',
      },
      {
        id: 'pt-4',
        section: 'Lights & Visibility',
        label: 'Verify headlights, brake lights, turn signals, hazards, and marker lights',
      },
      {
        id: 'pt-5',
        section: 'Hitch & Towing (N/A if unladen)',
        label: 'Verify coupler locked with safety pin, hitch pin clipped, and safety chains crossed',
      },
      {
        id: 'pt-6',
        section: 'Hitch & Towing (N/A if unladen)',
        label: 'Confirm 7-way cord secured with slack, breakaway cable attached, and stabilizer jacks up',
      },
      {
        id: 'pt-7',
        section: 'Hitch & Towing (N/A if unladen)',
        label: 'Perform low-speed manual trailer brake controller tug test',
        readingLabel: 'Brake gain',
      },
      {
        id: 'pt-8',
        section: 'Cabin & Cargo',
        label: 'Confirm exterior hatches, roof vents, awnings, and cargo tie-downs are locked',
      },
    ],
  },
  {
    key: 'preset-battery-health-check',
    title: 'Battery & Charging Health Check',
    category: 'battery',
    assetScope: 'all',
    intervalMonths: 6,
    description:
      'Semi-annual 12V starter / house battery voltage check, alternator charging voltage, terminal corrosion cleaning, and load health check.',
    items: [
      {
        id: 'bat-1',
        section: 'Voltage & Charging',
        label: 'Measure resting open-circuit voltage (engine/charger off ≥ 2 hrs)',
        readingLabel: 'Resting V',
        readingUnit: 'V',
        guidance: 'Healthy lead-acid ~12.6V+; AGM ~12.8V+; LiFePO4 ~13.2–13.4V.',
      },
      {
        id: 'bat-2',
        section: 'Voltage & Charging',
        label: 'Measure charging voltage (engine idling / shore converter active)',
        readingLabel: 'Charging V',
        readingUnit: 'V',
        guidance: 'Typically 13.8–14.5V depending on alternator / smart charger.',
      },
      {
        id: 'bat-3',
        section: 'Voltage & Charging',
        label: 'Check cranking voltage dip or tester SOH / CCA rating',
        readingLabel: 'Measured CCA',
        readingUnit: 'CCA',
      },
      {
        id: 'bat-4',
        section: 'Physical & Connections',
        label: 'Inspect battery terminals & clamps for corrosion, tightness, and dielectric grease',
      },
      {
        id: 'bat-5',
        section: 'Physical & Connections',
        label: 'Check hold-down bracket security, case swelling, and electrolyte level (if flooded)',
      },
      {
        id: 'bat-6',
        section: 'Physical & Connections',
        label: 'Verify breakaway battery or spare key fob batteries if applicable',
      },
    ],
  },
  {
    key: 'preset-winter-vehicle-prep',
    title: 'Winter Vehicle Prep & Cold-Weather Inspection',
    category: 'seasonal',
    assetScope: 'vehicle',
    intervalMonths: 12,
    dueMonth: 11,
    description:
      'Prepare trucks and SUVs for winter mountain passes: winter tires, -40°C washer fluid, coolant freeze point, wipers, battery, and emergency kit.',
    items: [
      {
        id: 'wv-1',
        section: 'Tires & Traction',
        label: 'Verify winter / 3PMSF tires mounted, tread depth checked, and cold PSI adjusted',
        readingLabel: 'Min tread',
        readingUnit: 'mm',
      },
      {
        id: 'wv-2',
        section: 'Tires & Traction',
        label: 'Re-torque wheel lug nuts to factory spec after seasonal swap',
        readingLabel: 'Lug torque',
        readingUnit: 'ft-lb',
      },
      {
        id: 'wv-3',
        section: 'Fluids & Visibility',
        label: 'Top up with -40°C winter windshield washer fluid and inspect wiper blades',
      },
      {
        id: 'wv-4',
        section: 'Fluids & Visibility',
        label: 'Check coolant freeze protection & reservoir level',
        readingLabel: 'Freeze point',
        readingUnit: '°C',
      },
      {
        id: 'wv-5',
        section: 'Electrical & Starting',
        label: 'Check 12V starter battery voltage and test block heater cord (if equipped)',
        readingLabel: 'Battery V',
        readingUnit: 'V',
      },
      {
        id: 'wv-6',
        section: 'Emergency & Recovery Kit',
        label: 'Verify snow brush/scraper, booster pack, tow strap, shovel, headlamp, and blanket onboard',
      },
    ],
  },
];

export function parseChecklistItems(itemsJson?: string | null): ChecklistTemplateItem[] {
  if (!itemsJson) return [];
  try {
    const parsed = JSON.parse(itemsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map((entry, idx) => ({
        id:
          typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `item-${idx + 1}`,
        label: typeof entry.label === 'string' ? entry.label.trim() : '',
        ...(typeof entry.section === 'string' && entry.section.trim()
          ? { section: entry.section.trim() }
          : {}),
        ...(typeof entry.readingLabel === 'string' && entry.readingLabel.trim()
          ? { readingLabel: entry.readingLabel.trim() }
          : {}),
        ...(typeof entry.readingUnit === 'string' && entry.readingUnit.trim()
          ? { readingUnit: entry.readingUnit.trim() }
          : {}),
        ...(typeof entry.guidance === 'string' && entry.guidance.trim()
          ? { guidance: entry.guidance.trim() }
          : {}),
      }))
      .filter((item) => Boolean(item.label));
  } catch {
    return [];
  }
}

export function serializeChecklistItems(items: ChecklistTemplateItem[]): string {
  const cleaned = items
    .slice(0, 80)
    .map((item, idx) => ({
      id: item.id?.trim() || `item-${idx + 1}`,
      label: item.label.trim().slice(0, 160),
      ...(item.section?.trim() ? { section: item.section.trim().slice(0, 60) } : {}),
      ...(item.readingLabel?.trim()
        ? { readingLabel: item.readingLabel.trim().slice(0, 40) }
        : {}),
      ...(item.readingUnit?.trim() ? { readingUnit: item.readingUnit.trim().slice(0, 20) } : {}),
      ...(item.guidance?.trim() ? { guidance: item.guidance.trim().slice(0, 240) } : {}),
    }))
    .filter((item) => Boolean(item.label));
  return JSON.stringify(cleaned);
}

export function parseChecklistResults(resultsJson?: string | null): ChecklistRunItemResult[] {
  if (!resultsJson) return [];
  try {
    const parsed = JSON.parse(resultsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map((entry, idx) => {
        const st = String(entry.status || 'pending');
        const status: ChecklistRunItemResult['status'] =
          st === 'pass' || st === 'flagged' || st === 'na' ? st : 'pending';
        return {
          itemId:
            typeof entry.itemId === 'string' && entry.itemId.trim()
              ? entry.itemId.trim()
              : `item-${idx + 1}`,
          label: typeof entry.label === 'string' ? entry.label.trim() : '',
          ...(typeof entry.section === 'string' && entry.section.trim()
            ? { section: entry.section.trim() }
            : {}),
          ...(typeof entry.readingLabel === 'string' && entry.readingLabel.trim()
            ? { readingLabel: entry.readingLabel.trim() }
            : {}),
          ...(typeof entry.readingUnit === 'string' && entry.readingUnit.trim()
            ? { readingUnit: entry.readingUnit.trim() }
            : {}),
          ...(typeof entry.guidance === 'string' && entry.guidance.trim()
            ? { guidance: entry.guidance.trim() }
            : {}),
          status,
          ...(typeof entry.reading === 'string' && entry.reading.trim()
            ? { reading: entry.reading.trim() }
            : {}),
          ...(typeof entry.notes === 'string' && entry.notes.trim()
            ? { notes: entry.notes.trim() }
            : {}),
          ...(typeof entry.linkedIssueId === 'string' && entry.linkedIssueId.trim()
            ? { linkedIssueId: entry.linkedIssueId.trim() }
            : {}),
        };
      })
      .filter((item) => Boolean(item.label));
  } catch {
    return [];
  }
}

export function serializeChecklistResults(results: ChecklistRunItemResult[]): string {
  const cleaned = results.slice(0, 80).map((item, idx) => ({
    itemId: item.itemId?.trim() || `item-${idx + 1}`,
    label: item.label.trim().slice(0, 160),
    ...(item.section?.trim() ? { section: item.section.trim().slice(0, 60) } : {}),
    ...(item.readingLabel?.trim()
      ? { readingLabel: item.readingLabel.trim().slice(0, 40) }
      : {}),
    ...(item.readingUnit?.trim() ? { readingUnit: item.readingUnit.trim().slice(0, 20) } : {}),
    ...(item.guidance?.trim() ? { guidance: item.guidance.trim().slice(0, 240) } : {}),
    status: item.status,
    ...(item.reading?.trim() ? { reading: item.reading.trim().slice(0, 60) } : {}),
    ...(item.notes?.trim() ? { notes: item.notes.trim().slice(0, 300) } : {}),
    ...(item.linkedIssueId?.trim() ? { linkedIssueId: item.linkedIssueId.trim() } : {}),
  }));
  return JSON.stringify(cleaned);
}

export function buildInitialResultsFromTemplate(
  template: ChecklistTemplate
): ChecklistRunItemResult[] {
  return parseChecklistItems(template.itemsJson).map((item) => ({
    itemId: item.id,
    section: item.section,
    label: item.label,
    readingLabel: item.readingLabel,
    readingUnit: item.readingUnit,
    guidance: item.guidance,
    status: 'pending',
  }));
}

export function summarizeRunResults(results: ChecklistRunItemResult[]): {
  total: number;
  checked: number;
  pass: number;
  flagged: number;
  na: number;
  pending: number;
  linkedIssues: number;
} {
  let pass = 0;
  let flagged = 0;
  let na = 0;
  let pending = 0;
  let linkedIssues = 0;
  for (const r of results) {
    if (r.status === 'pass') pass += 1;
    else if (r.status === 'flagged') flagged += 1;
    else if (r.status === 'na') na += 1;
    else pending += 1;
    if (r.linkedIssueId) linkedIssues += 1;
  }
  const total = results.length;
  return {
    total,
    checked: total - pending,
    pass,
    flagged,
    na,
    pending,
    linkedIssues,
  };
}

export function templateAppliesToVehicle(template: ChecklistTemplate, vehicle: Vehicle): boolean {
  if (template.vehicleId) {
    return template.vehicleId === vehicle.id;
  }
  const vType = vehicle.vehicleType === 'trailer' ? 'trailer' : 'vehicle';
  if (template.assetScope === 'all') return true;
  return template.assetScope === vType;
}

export function formatTemplateScheduleLabel(template: ChecklistTemplate): string {
  const parts: string[] = [];
  if (template.dueMonth && template.dueMonth >= 1 && template.dueMonth <= 12) {
    parts.push(`Annual (${MONTH_NAMES_SHORT[template.dueMonth - 1]})`);
  } else if (template.intervalMonths && template.intervalMonths >= 1) {
    parts.push(
      template.intervalMonths === 12
        ? 'Every 12 mos'
        : `Every ${template.intervalMonths} mos`
    );
  }
  if (template.intervalKm && template.intervalKm >= 100) {
    parts.push(`Every ${template.intervalKm.toLocaleString()} km`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'On-demand';
}

export function presetToTemplateDraft(preset: ChecklistPresetSeed): ChecklistTemplateDraft {
  return {
    title: preset.title,
    category: preset.category,
    assetScope: preset.assetScope,
    ...(preset.intervalMonths ? { intervalMonths: preset.intervalMonths } : {}),
    ...(preset.intervalKm ? { intervalKm: preset.intervalKm } : {}),
    ...(preset.dueMonth ? { dueMonth: preset.dueMonth } : {}),
    itemsJson: serializeChecklistItems(preset.items),
    isPreset: true,
  };
}

/**
 * Locates an existing household template corresponding to a built-in preset,
 * checking the current canonical title first and then any legacy preset titles
 * so previously seeded templates can be updated in-place without breaking runs.
 */
export function findMatchingTemplateForPreset(
  preset: ChecklistPresetSeed,
  templates: ChecklistTemplate[]
): ChecklistTemplate | null {
  const targetTitle = preset.title.trim().toLowerCase();
  const exact = templates.find((t) => t.title.trim().toLowerCase() === targetTitle);
  if (exact) return exact;

  if (preset.legacyTitles && preset.legacyTitles.length > 0) {
    const legacySet = new Set(preset.legacyTitles.map((lt) => lt.trim().toLowerCase()));
    const legacyMatch = templates.find((t) => legacySet.has(t.title.trim().toLowerCase()));
    if (legacyMatch) return legacyMatch;
  }
  return null;
}

/**
 * Returns true when an existing matched household template differs from the
 * latest built-in preset definition (title, schedule, scope, or step specs).
 */
export function presetNeedsUpgrade(
  preset: ChecklistPresetSeed,
  existing: ChecklistTemplate
): boolean {
  if (existing.title.trim().toLowerCase() !== preset.title.trim().toLowerCase()) return true;
  if (existing.category !== preset.category) return true;
  if (existing.assetScope !== preset.assetScope) return true;
  if ((existing.intervalMonths ?? undefined) !== (preset.intervalMonths ?? undefined)) return true;
  if ((existing.intervalKm ?? undefined) !== (preset.intervalKm ?? undefined)) return true;
  if ((existing.dueMonth ?? undefined) !== (preset.dueMonth ?? undefined)) return true;
  const canonicalItemsJson = serializeChecklistItems(preset.items);
  const existingNormalizedJson = serializeChecklistItems(parseChecklistItems(existing.itemsJson));
  return existingNormalizedJson !== canonicalItemsJson;
}

export function inferIssueCategoryForChecklistItem(
  templateCategory: ChecklistCategory,
  item: ChecklistRunItemResult
): IssueCategory {
  const hay = `${item.section || ''} ${item.label} ${item.notes || ''}`.toLowerCase();
  if (/battery|volt|cca|light|7-way|breakaway|wire|electric|converter|solar|fuse/.test(hay)) {
    return 'electrical';
  }
  if (/water|tank|plumb|antifreeze|anode|propane|fridge|furnace|toilet|sink|shower|heater/.test(hay)) {
    return 'plumbing_camper';
  }
  if (/seal|roof|window|latch|door|vent|awning|hatch|wiper|glass/.test(hay)) {
    return 'body_seals';
  }
  if (/tire|psi|lug|torque|bearing|hub|brake|axle|tread|wheel/.test(hay)) {
    return 'suspension_tires';
  }
  if (templateCategory === 'battery') return 'electrical';
  return 'mechanical';
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Evaluates all recurring & on-demand checklists against matching fleet assets
 * to determine overdue, due soon, completed-this-cycle, or on-demand status.
 */
export function calculateChecklistDueItems(
  templates: ChecklistTemplate[],
  runs: ChecklistRun[],
  vehicles: Vehicle[],
  expenses: Expense[],
  tireEvents: TireEvent[],
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): ChecklistDueItem[] {
  const refYear = Number(referenceDateIso.slice(0, 4)) || new Date().getFullYear();
  const refMonth = Number(referenceDateIso.slice(5, 7)) || new Date().getMonth() + 1;

  const odoByVehicle = new Map<string, number>();
  for (const v of vehicles) {
    odoByVehicle.set(v.id, getLatestOdometer(expenses, v.id, v.initialOdometer, tireEvents));
  }

  const out: ChecklistDueItem[] = [];

  for (const template of templates) {
    for (const vehicle of vehicles) {
      if (!templateAppliesToVehicle(template, vehicle)) continue;

      const matchingRuns = runs.filter(
        (r) => r.templateId === template.id && r.vehicleId === vehicle.id
      );

      const activeRun =
        matchingRuns
          .filter((r) => r.status === 'in_progress')
          .sort((a, b) => b.startedDate.localeCompare(a.startedDate))[0] || null;

      const lastCompletedRun =
        matchingRuns
          .filter((r) => r.status === 'completed')
          .sort((a, b) =>
            (b.completedDate || b.startedDate).localeCompare(a.completedDate || a.startedDate)
          )[0] || null;

      const lastDoneDate = lastCompletedRun
        ? lastCompletedRun.completedDate || lastCompletedRun.startedDate
        : null;

      const hasDueMonth =
        typeof template.dueMonth === 'number' && template.dueMonth >= 1 && template.dueMonth <= 12;
      const hasIntervalMonths =
        typeof template.intervalMonths === 'number' && template.intervalMonths >= 1;
      const hasIntervalKm =
        typeof template.intervalKm === 'number' &&
        template.intervalKm >= 100 &&
        vehicle.vehicleType !== 'trailer';

      if (!hasDueMonth && !hasIntervalMonths && !hasIntervalKm) {
        out.push({
          key: `${template.id}:${vehicle.id}`,
          template,
          vehicle,
          dueState: 'on_demand',
          reasonText: lastDoneDate ? `Last run ${lastDoneDate}` : 'Ready anytime',
          lastCompletedRun,
          activeRun,
          nextDueDate: null,
          nextDueOdometer: null,
          daysUntilDue: null,
          kmRemaining: null,
        });
        continue;
      }

      let dateState: ChecklistDueState = 'ok';
      let nextDueDate: string | null = null;
      let daysUntilDue: number | null = null;
      let dateReason = '';

      if (hasDueMonth) {
        const dueM = template.dueMonth!;
        // Anchor target cycle date as the 15th of dueMonth
        // Determine whether this year's seasonal window is relevant
        const targetYear =
          dueM < refMonth - 2 ? refYear + 1 : dueM > refMonth + 9 ? refYear - 1 : refYear;
        const cycleAnchor = `${targetYear}-${String(dueM).padStart(2, '0')}-15`;
        const completedForCycle =
          lastDoneDate !== null && Math.abs(daysBetweenIso(lastDoneDate, cycleAnchor)) <= 75;

        if (completedForCycle) {
          const nextCycle = `${targetYear + 1}-${String(dueM).padStart(2, '0')}-15`;
          nextDueDate = nextCycle;
          daysUntilDue = daysBetweenIso(referenceDateIso, nextCycle);
          dateState = 'ok';
          dateReason = `Done ${lastDoneDate} · Next ${MONTH_NAMES_SHORT[dueM - 1]} ${targetYear + 1}`;
        } else {
          nextDueDate = cycleAnchor;
          daysUntilDue = daysBetweenIso(referenceDateIso, cycleAnchor);
          if (daysUntilDue <= 0) {
            dateState = 'overdue';
            dateReason = `Due ${MONTH_NAMES_SHORT[dueM - 1]} ${targetYear}`;
          } else if (daysUntilDue <= 35) {
            dateState = 'due_soon';
            dateReason = `Due in ${daysUntilDue}d (${MONTH_NAMES_SHORT[dueM - 1]})`;
          } else {
            dateState = 'ok';
            dateReason = `Next ${MONTH_NAMES_SHORT[dueM - 1]} ${targetYear}`;
          }
        }
      } else if (hasIntervalMonths) {
        if (!lastDoneDate) {
          dateState = 'due_soon';
          dateReason = `Not run yet (every ${template.intervalMonths} mos)`;
        } else {
          const computedNext = addMonthsToIsoDate(lastDoneDate, template.intervalMonths!);
          if (computedNext) {
            nextDueDate = computedNext;
            daysUntilDue = daysBetweenIso(referenceDateIso, computedNext);
            if (daysUntilDue <= 0) {
              dateState = 'overdue';
              dateReason = `Overdue by ${Math.abs(daysUntilDue)}d (last ${lastDoneDate})`;
            } else if (daysUntilDue <= 30) {
              dateState = 'due_soon';
              dateReason = `Due in ${daysUntilDue}d (${computedNext})`;
            } else {
              dateState = 'ok';
              dateReason = `Next ${computedNext}`;
            }
          }
        }
      }

      let kmState: ChecklistDueState = 'ok';
      let nextDueOdometer: number | null = null;
      let kmRemaining: number | null = null;
      let kmReason = '';

      if (hasIntervalKm) {
        const latestOdo = odoByVehicle.get(vehicle.id) || 0;
        const baseOdo =
          typeof lastCompletedRun?.odometer === 'number'
            ? lastCompletedRun.odometer
            : vehicle.initialOdometer || 0;
        nextDueOdometer = baseOdo + template.intervalKm!;
        kmRemaining = nextDueOdometer - latestOdo;
        if (kmRemaining <= 0) {
          kmState = 'overdue';
          kmReason = `Overdue by ${Math.abs(kmRemaining).toLocaleString()} km`;
        } else if (kmRemaining <= 1000) {
          kmState = 'due_soon';
          kmReason = `Due in ${kmRemaining.toLocaleString()} km`;
        } else {
          kmState = 'ok';
          kmReason = `Next at ${nextDueOdometer.toLocaleString()} km`;
        }
      }

      const rank = (s: ChecklistDueState) =>
        s === 'overdue' ? 0 : s === 'due_soon' ? 1 : s === 'ok' ? 2 : 3;

      const finalState: ChecklistDueState =
        rank(kmState) < rank(dateState) ? kmState : dateState;
      const reasonText =
        rank(kmState) < rank(dateState)
          ? kmReason || dateReason
          : dateReason || kmReason || 'Scheduled';

      out.push({
        key: `${template.id}:${vehicle.id}`,
        template,
        vehicle,
        dueState: finalState,
        reasonText,
        lastCompletedRun,
        activeRun,
        nextDueDate,
        nextDueOdometer,
        daysUntilDue,
        kmRemaining,
      });
    }
  }

  const stateRank = (item: ChecklistDueItem) => {
    if (item.activeRun) return 0;
    if (item.dueState === 'overdue') return 1;
    if (item.dueState === 'due_soon') return 2;
    if (item.dueState === 'ok') return 3;
    return 4;
  };

  return out.sort((a, b) => {
    const rDiff = stateRank(a) - stateRank(b);
    if (rDiff !== 0) return rDiff;
    const tCmp = a.template.title.localeCompare(b.template.title);
    return tCmp !== 0 ? tCmp : a.vehicle.name.localeCompare(b.vehicle.name);
  });
}
