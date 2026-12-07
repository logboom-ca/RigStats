import type { MaintenancePlanPreset, Vehicle } from '../types';

export const MANUFACTURER_MAINTENANCE_PRESETS: MaintenancePlanPreset[] = [
  {
    id: 'toyota-truck-suv',
    name: 'Toyota Tundra / Modern Truck & SUV (Standard)',
    manufacturer: 'Toyota / Lexus',
    dutyProfile: 'Standard Toyota Canada Schedule (16,000 km / 12 mo oil; 8,000 km rotations)',
    description:
      'Factory Toyota Canada schedule for 2022–2026 Tundra (3.4L i-FORCE twin-turbo), Sequoia, Tacoma, RAV4, and Highlander using 0W-20 / 0W-16 synthetic.',
    recommendedMakes: ['toyota', 'lexus'],
    items: [
      {
        title: 'Engine Oil & Filter',
        subCategory: 'Oil Change',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'oil,0w-20,0w-16,5w-30,oil filter,lube',
        notes: 'Toyota Service Level 2 full synthetic 0W-20 oil & OEM filter (16,000 km / 12 mo). Switch to Severe Duty (8,000 km) for towing, cold short trips, or dusty roads.',
      },
      {
        title: 'Tire Rotation & Service #1 Inspection',
        subCategory: 'Tires',
        intervalKm: 8000,
        triggerMode: 'distance_only',
        matchKeywords: 'rotation,rotate,tire swap,seasonal swap,balance',
        notes: 'Toyota Service Level 1: rotate tires, inspect tread depth, visual brake & fluid check, and torque lug nuts.',
      },
      {
        title: 'Wiper Blades & 12V Battery Check',
        subCategory: 'Consumables',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'wiper,blade,battery,12v',
        notes: 'Replace worn wiper inserts and load-test 12V battery before winter.',
      },
      {
        title: 'Cabin Air Filter',
        subCategory: 'Consumables',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'cabin filter,cabin air,hvac filter',
        notes: 'Inspect every 8,000 km; replace charcoal/HEPA cabin filter every 24,000 km (sooner in wildfire smoke/dust).',
      },
      {
        title: 'Engine Air Filter',
        subCategory: 'Consumables',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'air filter,engine air,intake filter',
        notes: 'Inspect every 16,000 km; replace at 48,000 km or earlier on gravel roads.',
      },
      {
        title: 'Brake Inspection & Fluid Service',
        subCategory: 'Brakes',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake,rotor,pad,caliper,brake fluid',
        notes: 'Measure pad thickness, service caliper slide pins, and flush DOT 3/4 brake fluid.',
      },
      {
        title: 'Front & Rear Differential Fluid',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'differential,diff fluid,gear oil,axle',
        notes: 'Inspect/replace hypoid gear oil; shorten to 24,000 km under towing or heavy loads.',
      },
      {
        title: 'Transfer Case Oil (4WD / AWD)',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'transfer case,t-case,4wd fluid',
        notes: 'Drain and refill transfer case lubricant and inspect seals.',
      },
      {
        title: 'Spark Plugs (Iridium — i-FORCE Twin-Turbo)',
        subCategory: 'Scheduled Service',
        intervalKm: 64000,
        triggerMode: 'distance_only',
        matchKeywords: 'spark plug,ignition,tune up',
        notes: 'Factory 64,000 km (40,000 mi) replacement interval for Toyota 3.4L twin-turbo V6 engines.',
      },
      {
        title: 'Automatic Transmission Fluid (Toyota WS)',
        subCategory: 'Scheduled Service',
        intervalKm: 96000,
        intervalMonths: 72,
        triggerMode: 'whichever_first',
        matchKeywords: 'transmission,atf,trans fluid,ws fluid',
        notes: 'Inspect/replace with Toyota WS ATF (48,000 km if frequent heavy towing).',
      },
      {
        title: 'Engine Coolant Flush (Toyota SLL)',
        subCategory: 'Scheduled Service',
        intervalKm: 160000,
        intervalMonths: 120,
        triggerMode: 'whichever_first',
        matchKeywords: 'coolant,antifreeze,radiator flush',
        notes: 'Initial Toyota Super Long Life coolant flush at 160,000 km / 10 years, then every 80,000 km / 5 years.',
      },
    ],
  },
  {
    id: 'toyota-truck-suv-severe',
    name: 'Toyota Tundra / Modern Truck & SUV (Severe Duty)',
    manufacturer: 'Toyota / Lexus',
    dutyProfile: 'Severe Duty / Special Operating Conditions (8,000 km / 6 mo oil)',
    description:
      'Factory Toyota Special Operating Conditions schedule for towing, heavy payload/canopy, gravel or dusty roads, mountain grades, 4WD off-road, or sub-zero winter short trips.',
    recommendedMakes: ['toyota', 'lexus'],
    items: [
      {
        title: 'Engine Oil & Filter (Severe Duty)',
        subCategory: 'Oil Change',
        intervalKm: 8000,
        intervalMonths: 6,
        triggerMode: 'whichever_first',
        matchKeywords: 'oil,0w-20,0w-16,5w-30,oil filter,lube',
        notes: 'Toyota Special Operating Conditions full synthetic 0W-20 oil & OEM filter interval (8,000 km / 5,000 mi / 6 mo) for towing, turbo heat, dusty roads, or cold short trips.',
      },
      {
        title: 'Tire Rotation & Torque Check',
        subCategory: 'Tires',
        intervalKm: 8000,
        triggerMode: 'distance_only',
        matchKeywords: 'rotation,rotate,tire swap,seasonal swap,balance',
        notes: 'Rotate tires, verify load-range pressures, inspect sidewalls, and re-torque lug nuts.',
      },
      {
        title: 'Propeller Shaft Re-Torque & Grease (4WD)',
        subCategory: 'Scheduled Service',
        intervalKm: 8000,
        triggerMode: 'distance_only',
        matchKeywords: 'propeller shaft,driveshaft,u-joint,grease,spider joint,re-torque',
        notes: 'Toyota severe-duty truck/4Runner service: re-torque propeller shaft bolts and lubricate greaseable U-joints/yokes.',
      },
      {
        title: 'Wiper Blades & 12V Battery Load Test',
        subCategory: 'Consumables',
        intervalKm: 12000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'wiper,blade,battery,12v',
        notes: 'Replace wiper blades before storm/winter season and load-test 12V battery.',
      },
      {
        title: 'Chassis, Frame & Undercarriage Inspection',
        subCategory: 'Inspection',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'rust,undercoat,frame,chassis,ball joint,boot,inspection,fluid film',
        notes: 'Inspect suspension ball joints, axle boots, steering linkages, and frame rust protection after winter/off-road use.',
      },
      {
        title: 'Cabin Air Filter (Severe / Dust)',
        subCategory: 'Consumables',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'cabin filter,cabin air,hvac filter',
        notes: 'Accelerated replacement for gravel dust, wildfire smoke, and heavy HVAC use.',
      },
      {
        title: 'Engine Air Filter (Severe / Dust)',
        subCategory: 'Consumables',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'air filter,engine air,intake filter',
        notes: 'Inspect every 8,000 km on dusty/unpaved roads; replace every 24,000 km.',
      },
      {
        title: 'Brake Inspection, Slide Pins & Fluid Flush',
        subCategory: 'Brakes',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake,rotor,pad,caliper,brake fluid',
        notes: 'Clean and lubricate corroded winter caliper slide pins, inspect pads/rotors, and flush DOT 3/4 fluid.',
      },
      {
        title: 'Front & Rear Differential Fluid (Towing / 4WD)',
        subCategory: 'Scheduled Service',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'differential,diff fluid,gear oil,axle',
        notes: 'Toyota Special Operating Conditions 24,000 km / 15,000 mi hypoid gear oil change for towing or heavy loads.',
      },
      {
        title: 'Transfer Case Oil (4WD / Towing)',
        subCategory: 'Scheduled Service',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'transfer case,t-case,4wd fluid',
        notes: 'Drain and refill transfer case lubricant at severe-duty interval for towing and 4WD operation.',
      },
      {
        title: 'Automatic Transmission Fluid (Toyota WS — Severe)',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'transmission,atf,trans fluid,ws fluid',
        notes: 'Drain and refill with Toyota WS ATF to protect clutches from towing and mountain-grade heat.',
      },
      {
        title: 'Spark Plugs (Iridium — Turbo / Severe)',
        subCategory: 'Scheduled Service',
        intervalKm: 64000,
        triggerMode: 'distance_only',
        matchKeywords: 'spark plug,ignition,tune up',
        notes: 'Matches Toyota i-FORCE twin-turbo 64,000 km (40,000 mi) plug interval and severe-duty ignition upkeep.',
      },
      {
        title: 'Engine Coolant Flush (Toyota SLL)',
        subCategory: 'Scheduled Service',
        intervalKm: 80000,
        intervalMonths: 60,
        triggerMode: 'whichever_first',
        matchKeywords: 'coolant,antifreeze,radiator flush',
        notes: 'Refresh Toyota Super Long Life coolant and verify sub-zero freeze protection under towing heat.',
      },
    ],
  },
  {
    id: 'toyota-4runner-v6',
    name: 'Toyota 4Runner / 4.0L V6 (Standard)',
    manufacturer: 'Toyota / Lexus',
    dutyProfile: 'Toyota Canada 5th-Gen 4Runner Schedule (8,000 km / 6 mo oil; 192k plugs)',
    description:
      'Factory Toyota Canada schedule for 2010–2024 4Runner (4.0L V6 1GR-FE) and FJ Cruiser: 8,000 km oil & propeller shaft grease, 48,000 km filters/driveline, 192,000 km iridium spark plugs.',
    recommendedMakes: ['toyota', 'lexus'],
    items: [
      {
        title: 'Engine Oil & Filter (0W-20 Synthetic)',
        subCategory: 'Oil Change',
        intervalKm: 8000,
        intervalMonths: 6,
        triggerMode: 'whichever_first',
        matchKeywords: 'oil,0w-20,5w-30,oil filter,lube',
        notes: 'Toyota Canada 8,000 km / 6 mo Service #1 full synthetic 0W-20 oil & OEM filter change.',
      },
      {
        title: 'Tire Rotation & Multi-Point Inspection',
        subCategory: 'Tires',
        intervalKm: 8000,
        triggerMode: 'distance_only',
        matchKeywords: 'rotation,rotate,tire swap,seasonal swap,balance',
        notes: 'Rotate tires, check tread depth, inspect brakes, and torque lug nuts.',
      },
      {
        title: 'Propeller Shaft Grease & Re-Torque Bolts (4WD)',
        subCategory: 'Scheduled Service',
        intervalKm: 8000,
        triggerMode: 'distance_only',
        matchKeywords: 'propeller shaft,driveshaft,u-joint,grease,zerk,re-torque',
        notes: 'Signature 5th-gen 4Runner 4WD service: lubricate driveshaft zerks/spider joints and re-torque flange bolts.',
      },
      {
        title: 'Wiper Blades & 12V Battery Check',
        subCategory: 'Consumables',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'wiper,blade,battery,12v',
        notes: 'Replace wiper inserts and load-test 12V battery annually before winter.',
      },
      {
        title: 'Cabin Air Filter',
        subCategory: 'Consumables',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'cabin filter,cabin air,hvac filter',
        notes: 'Inspect every 16,000 km; replace every 24,000 km or sooner in dusty/smoke conditions.',
      },
      {
        title: 'Engine Air Filter',
        subCategory: 'Consumables',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'air filter,engine air,intake filter',
        notes: 'Replace engine intake air filter at 48,000 km (24,000 km on gravel/dusty roads).',
      },
      {
        title: 'Brake Inspection & Fluid Service',
        subCategory: 'Brakes',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake,rotor,pad,caliper,brake fluid',
        notes: 'Inspect pads/rotors, clean slide pins, and flush DOT 3 brake fluid.',
      },
      {
        title: 'Front & Rear Differential Fluid',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'differential,diff fluid,gear oil,axle',
        notes: 'Replace hypoid gear oil for Canadian winter & 4WD reliability (96k normal highway / 24k heavy towing).',
      },
      {
        title: 'Transfer Case Oil (4WD)',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'transfer case,t-case,4wd fluid',
        notes: 'Drain and refill 4WD transfer case lubricant and inspect seals.',
      },
      {
        title: 'Automatic Transmission Fluid (Toyota WS)',
        subCategory: 'Scheduled Service',
        intervalKm: 96000,
        intervalMonths: 72,
        triggerMode: 'whichever_first',
        matchKeywords: 'transmission,atf,trans fluid,ws fluid',
        notes: 'Drain and refill with Toyota WS ATF (shorten to 48,000 km if towing).',
      },
      {
        title: 'Engine Coolant Flush (Toyota SLL)',
        subCategory: 'Scheduled Service',
        intervalKm: 160000,
        intervalMonths: 120,
        triggerMode: 'whichever_first',
        matchKeywords: 'coolant,antifreeze,radiator flush',
        notes: 'Initial flush at 160,000 km / 10 years with Toyota Super Long Life Pink coolant, then every 80,000 km.',
      },
      {
        title: 'Spark Plugs (Iridium — 4.0L V6)',
        subCategory: 'Scheduled Service',
        intervalKm: 192000,
        triggerMode: 'distance_only',
        matchKeywords: 'spark plug,ignition,tune up',
        notes: 'Factory Toyota 1GR-FE 4.0L V6 iridium plug interval (192,000 km / 120,000 mi).',
      },
    ],
  },
  {
    id: 'toyota-4runner-v6-severe',
    name: 'Toyota 4Runner / 4.0L V6 (Severe Duty)',
    manufacturer: 'Toyota / Lexus',
    dutyProfile: 'Severe Duty / Towing & Off-Road (5,000 km / 6 mo oil; 24k driveline)',
    description:
      'Accelerated Toyota Special Operating Conditions schedule for 2010–2024 4Runner towing, off-road trails, gravel dust, mountain grades, or sub-zero short trips.',
    recommendedMakes: ['toyota', 'lexus'],
    items: [
      {
        title: 'Engine Oil & Filter (Severe Duty)',
        subCategory: 'Oil Change',
        intervalKm: 5000,
        intervalMonths: 6,
        triggerMode: 'whichever_first',
        matchKeywords: 'oil,0w-20,5w-30,oil filter,lube',
        notes: 'Shortened 5,000 km / 6 mo oil change for heavy winter short trips, dusty trails, or towing.',
      },
      {
        title: 'Tire Rotation & Torque Check',
        subCategory: 'Tires',
        intervalKm: 8000,
        triggerMode: 'distance_only',
        matchKeywords: 'rotation,rotate,tire swap,seasonal swap,balance',
        notes: 'Rotate tires, inspect off-road/winter tread & sidewalls, and torque lug nuts.',
      },
      {
        title: 'Propeller Shaft Grease & Re-Torque Bolts (4WD)',
        subCategory: 'Scheduled Service',
        intervalKm: 8000,
        triggerMode: 'distance_only',
        matchKeywords: 'propeller shaft,driveshaft,u-joint,grease,zerk,re-torque',
        notes: 'Grease all driveshaft zerks/yokes (especially after water crossings or winter salt) and re-torque bolts.',
      },
      {
        title: 'Wiper Blades & 12V Battery Load Test',
        subCategory: 'Consumables',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'wiper,blade,battery,12v',
        notes: 'Replace wiper blades and load-test 12V battery ahead of sub-zero temperatures.',
      },
      {
        title: 'Frame, Ball Joints & Undercarriage Rust Inspection',
        subCategory: 'Inspection',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'rust,undercoat,frame,chassis,ball joint,boot,inspection,fluid film',
        notes: 'Annual 4Runner frame rust inspection/undercoating, CV boots, and lower ball joint check.',
      },
      {
        title: 'Cabin Air Filter (Severe / Dust)',
        subCategory: 'Consumables',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'cabin filter,cabin air,hvac filter',
        notes: 'Annual replacement for forest service roads, gravel dust, and wildfire smoke.',
      },
      {
        title: 'Engine Air Filter (Severe / Dust)',
        subCategory: 'Consumables',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'air filter,engine air,intake filter',
        notes: 'Inspect every 8,000 km on unpaved roads; replace every 24,000 km.',
      },
      {
        title: 'Brake Inspection, Slide Pins & Fluid Flush',
        subCategory: 'Brakes',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake,rotor,pad,caliper,brake fluid',
        notes: 'Clean winter-seized slide pins, check pads/rotors, and flush brake fluid.',
      },
      {
        title: 'Front & Rear Differential Fluid (4WD / Towing)',
        subCategory: 'Scheduled Service',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'differential,diff fluid,gear oil,axle',
        notes: 'Toyota Special Operating Conditions 24,000 km / 15,000 mi gear oil change for 4WD, mud, or towing.',
      },
      {
        title: 'Transfer Case Oil (4WD / Towing)',
        subCategory: 'Scheduled Service',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'transfer case,t-case,4wd fluid',
        notes: 'Drain and refill transfer case lubricant every 24,000 km under severe 4WD/towing duty.',
      },
      {
        title: 'Automatic Transmission Fluid (Toyota WS — Severe)',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'transmission,atf,trans fluid,ws fluid',
        notes: 'Half-interval Toyota WS ATF drain-and-fill for towing and mountain grades.',
      },
      {
        title: 'Engine Coolant Flush (Toyota SLL)',
        subCategory: 'Scheduled Service',
        intervalKm: 80000,
        intervalMonths: 60,
        triggerMode: 'whichever_first',
        matchKeywords: 'coolant,antifreeze,radiator flush',
        notes: 'Verify freeze protection and refresh Toyota Super Long Life coolant.',
      },
      {
        title: 'Spark Plugs (Iridium — 4.0L V6)',
        subCategory: 'Scheduled Service',
        intervalKm: 192000,
        triggerMode: 'distance_only',
        matchKeywords: 'spark plug,ignition,tune up',
        notes: 'Inspect at 96,000 km; replace OEM iridium plugs at 192,000 km (120,000 mi).',
      },
    ],
  },
  {
    id: 'severe-towing-winter',
    name: 'Severe Duty / Towing & Winter (Universal)',
    manufacturer: 'All Trucks & SUVs',
    dutyProfile: 'Severe Schedule (6,000 km / 6 mo)',
    description:
      'Universal accelerated intervals for non-Toyota trucks and SUVs doing frequent trailer towing, mountain grades, gravel roads, or sub-zero winter commuting.',
    recommendedMakes: [],
    items: [
      {
        title: 'Engine Oil & Filter (Severe / Towing)',
        subCategory: 'Oil Change',
        intervalKm: 6000,
        intervalMonths: 6,
        triggerMode: 'whichever_first',
        matchKeywords: 'oil,0w-20,5w-30,oil filter,lube',
        notes: 'Shortened synthetic oil interval for turbo/towing heat and cold starts.',
      },
      {
        title: 'Tire Rotation & Torque Check',
        subCategory: 'Tires',
        intervalKm: 8000,
        triggerMode: 'distance_only',
        matchKeywords: 'rotation,rotate,tire swap,seasonal swap',
        notes: 'Rotate tires and inspect sidewall wear and load-range pressures.',
      },
      {
        title: 'Cabin & Engine Air Filters',
        subCategory: 'Scheduled Service',
        intervalKm: 24000,
        intervalMonths: 18,
        triggerMode: 'whichever_first',
        matchKeywords: 'air filter,cabin filter,intake filter',
        notes: 'Dusty trail and winter road grit clog filters faster.',
      },
      {
        title: 'Differential & Transfer Case Fluid',
        subCategory: 'Scheduled Service',
        intervalKm: 24000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'differential,diff fluid,transfer case,axle,gear oil',
        notes: 'Critical driveline fluid refresh for trailer hauling and 4WD use.',
      },
      {
        title: 'Brake Service & Fluid Flush',
        subCategory: 'Brakes',
        intervalKm: 32000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake,rotor,pad,brake fluid,caliper',
        notes: 'Service corroded winter slide pins and flush moisture-laden brake fluid.',
      },
      {
        title: 'Automatic Transmission Fluid (Towing)',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'transmission,atf,trans fluid',
        notes: 'Half-interval ATF drain-and-fill to protect clutches from towing heat.',
      },
      {
        title: 'Undercarriage Rust / Frame Inspection',
        subCategory: 'Inspection',
        intervalKm: 16000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'rust,undercoat,frame,inspection,fluid film',
        notes: 'Annual pre-winter undercoating and driveline U-joint grease check.',
      },
      {
        title: 'Engine Coolant Flush',
        subCategory: 'Scheduled Service',
        intervalKm: 80000,
        intervalMonths: 60,
        triggerMode: 'whichever_first',
        matchKeywords: 'coolant,antifreeze,radiator',
        notes: 'Verify freeze protection and refresh coolant additives.',
      },
    ],
  },
  {
    id: 'domestic-truck-suv',
    name: 'Ford / GM / Ram Truck & SUV',
    manufacturer: 'Ford / Chevrolet / GMC / Ram',
    dutyProfile: 'Standard Factory Schedule (8,000–10,000 km)',
    description:
      'Recommended service plan for F-150, Silverado, Sierra, Ram 1500, Bronco, Tahoe, and Jeep SUVs.',
    recommendedMakes: ['ford', 'chevrolet', 'chevy', 'gmc', 'ram', 'dodge', 'jeep'],
    items: [
      {
        title: 'Engine Oil & Filter',
        subCategory: 'Oil Change',
        intervalKm: 8000,
        intervalMonths: 6,
        triggerMode: 'whichever_first',
        matchKeywords: 'oil,5w-30,0w-20,5w-20,oil filter,lube',
        notes: 'Full synthetic dexos / Motorcraft / MS-6395 spec oil and filter.',
      },
      {
        title: 'Tire Rotation & Alignment Check',
        subCategory: 'Tires',
        intervalKm: 10000,
        triggerMode: 'distance_only',
        matchKeywords: 'rotation,rotate,tire swap,alignment',
        notes: 'Rotate tires and verify even shoulder wear.',
      },
      {
        title: 'Cabin Air Filter',
        subCategory: 'Scheduled Service',
        intervalKm: 32000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'cabin filter,cabin air',
        notes: 'Replace cabin particulate filter.',
      },
      {
        title: 'Engine Air Filter',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'air filter,engine air',
        notes: 'Replace engine intake air filter element.',
      },
      {
        title: 'Brake Inspection & Fluid Flush',
        subCategory: 'Brakes',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake,rotor,pad,brake fluid',
        notes: 'Inspect pads/rotors and flush brake hydraulic fluid.',
      },
      {
        title: 'Axle / Differential & Transfer Case Fluid',
        subCategory: 'Scheduled Service',
        intervalKm: 72000,
        intervalMonths: 48,
        triggerMode: 'whichever_first',
        matchKeywords: 'differential,diff,axle,transfer case',
        notes: 'Change front/rear axle lubricant and 4WD transfer case fluid.',
      },
      {
        title: 'Automatic Transmission Fluid & Filter',
        subCategory: 'Scheduled Service',
        intervalKm: 96000,
        intervalMonths: 72,
        triggerMode: 'whichever_first',
        matchKeywords: 'transmission,atf,trans fluid',
        notes: 'Service transmission fluid and pan filter (48k km if heavy towing).',
      },
      {
        title: 'Spark Plugs',
        subCategory: 'Scheduled Service',
        intervalKm: 96000,
        triggerMode: 'distance_only',
        matchKeywords: 'spark plug,tune up',
        notes: 'Replace OEM platinum/iridium spark plugs.',
      },
      {
        title: 'Engine Coolant Flush',
        subCategory: 'Scheduled Service',
        intervalKm: 160000,
        intervalMonths: 120,
        triggerMode: 'whichever_first',
        matchKeywords: 'coolant,antifreeze,radiator',
        notes: 'Flush and refill with OEM extended-life coolant.',
      },
    ],
  },
  {
    id: 'honda-subaru-awd',
    name: 'Honda / Subaru / Mazda Passenger & AWD',
    manufacturer: 'Honda / Acura / Subaru / Mazda / Nissan',
    dutyProfile: 'Standard Factory Schedule (8,000–10,000 km)',
    description:
      'Factory schedule for CR-V, Pilot, Civic, Outback, Forester, Crosstrek, CX-5, and CX-50.',
    recommendedMakes: ['honda', 'acura', 'subaru', 'mazda', 'nissan', 'infiniti', 'hyundai', 'kia'],
    items: [
      {
        title: 'Engine Oil & Filter',
        subCategory: 'Oil Change',
        intervalKm: 8000,
        intervalMonths: 6,
        triggerMode: 'whichever_first',
        matchKeywords: 'oil,0w-20,0w-16,5w-30,oil filter',
        notes: 'Full synthetic oil and OEM filter change.',
      },
      {
        title: 'Tire Rotation & Tread Balance',
        subCategory: 'Tires',
        intervalKm: 10000,
        triggerMode: 'distance_only',
        matchKeywords: 'rotation,rotate,tire swap,seasonal swap',
        notes: 'Keep rolling circumferences matched to protect AWD couplings.',
      },
      {
        title: 'Cabin & Engine Air Filters',
        subCategory: 'Scheduled Service',
        intervalKm: 30000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'air filter,cabin filter',
        notes: 'Replace engine intake and cabin air filters.',
      },
      {
        title: 'Brake Fluid Flush & Service',
        subCategory: 'Brakes',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake,rotor,pad,brake fluid',
        notes: 'Honda & Subaru recommend DOT 3/4 brake fluid every 3 years regardless of km.',
      },
      {
        title: 'AWD Rear Differential Fluid',
        subCategory: 'Scheduled Service',
        intervalKm: 48000,
        intervalMonths: 36,
        triggerMode: 'whichever_first',
        matchKeywords: 'differential,diff,dual pump,awd fluid',
        notes: 'Replace rear differential / AWD coupling fluid.',
      },
      {
        title: 'CVT / Automatic Transmission Fluid',
        subCategory: 'Scheduled Service',
        intervalKm: 60000,
        intervalMonths: 48,
        triggerMode: 'whichever_first',
        matchKeywords: 'transmission,cvt,atf,trans fluid',
        notes: 'Drain and refill OEM CVT or ATF fluid.',
      },
      {
        title: 'Spark Plugs',
        subCategory: 'Scheduled Service',
        intervalKm: 100000,
        triggerMode: 'distance_only',
        matchKeywords: 'spark plug,ignition',
        notes: 'Replace iridium spark plugs.',
      },
      {
        title: 'Engine Coolant Flush',
        subCategory: 'Scheduled Service',
        intervalKm: 160000,
        intervalMonths: 120,
        triggerMode: 'whichever_first',
        matchKeywords: 'coolant,antifreeze',
        notes: 'Flush and refill with OEM silicate-free coolant.',
      },
    ],
  },
  {
    id: 'ev-hybrid-schedule',
    name: 'Electric / Plug-In Hybrid (EV / PHEV)',
    manufacturer: 'Tesla / Rivian / Hyundai / Ford EV',
    dutyProfile: 'EV / PHEV Maintenance Schedule',
    description:
      'Low-maintenance schedule focused on tire rotations, cabin HEPA filters, brake slide-pin cleaning, and thermal coolant.',
    recommendedMakes: ['tesla', 'rivian', 'polestar', 'lucid', 'volvo'],
    items: [
      {
        title: 'Tire Rotation & Alignment Check',
        subCategory: 'Tires',
        intervalKm: 10000,
        triggerMode: 'distance_only',
        matchKeywords: 'rotation,rotate,tire swap,alignment',
        notes: 'High EV torque accelerates tire wear; rotate every 10,000 km.',
      },
      {
        title: 'Brake Caliper Cleaning & Lubrication',
        subCategory: 'Brakes',
        intervalKm: 20000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake,caliper,lubricat,slide pin',
        notes: 'Regenerative braking reduces pad use; clean and lube pins annually in winter climates.',
      },
      {
        title: 'Cabin Air / HEPA Filter',
        subCategory: 'Scheduled Service',
        intervalKm: 32000,
        intervalMonths: 24,
        triggerMode: 'whichever_first',
        matchKeywords: 'cabin filter,hepa,air filter',
        notes: 'Replace cabin air filter elements.',
      },
      {
        title: 'Brake Fluid Moisture Test / Flush',
        subCategory: 'Brakes',
        intervalKm: 64000,
        intervalMonths: 48,
        triggerMode: 'whichever_first',
        matchKeywords: 'brake fluid,flush',
        notes: 'Test moisture content and flush DOT 4 brake fluid.',
      },
      {
        title: 'Wiper Blades & 12V / Low-Voltage Battery',
        subCategory: 'Parts/DIY',
        intervalKm: 24000,
        intervalMonths: 18,
        triggerMode: 'whichever_first',
        matchKeywords: 'wiper,battery,12v',
        notes: 'Replace wiper blades and inspect low-voltage auxiliary battery health.',
      },
      {
        title: 'Battery & Drive Unit Coolant Inspection',
        subCategory: 'Scheduled Service',
        intervalKm: 120000,
        intervalMonths: 72,
        triggerMode: 'whichever_first',
        matchKeywords: 'coolant,thermal,battery coolant,drive unit',
        notes: 'Inspect thermal management loop and gearbox oil if equipped.',
      },
    ],
  },
  {
    id: 'trailer-running-gear-core',
    name: 'Core Trailer Running Gear Pack',
    manufacturer: 'All Trailers',
    dutyProfile: 'Running Gear, Brakes, Bearings & Safety (All Trailer Types)',
    description:
      'Essential safety and running-gear maintenance plan for travel, utility, flatbed, boat, and cargo trailers: bearing repacks, electric brakes, tires/lugs, breakaway system, and coupler hardware.',
    recommendedMakes: [],
    assetType: 'trailer',
    items: [
      {
        title: 'Wheel Bearing Repack & Seal Inspection',
        subCategory: 'Running Gear · Wheel Bearings & Grease Seals',
        intervalKm: 15000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'bearing,repack,grease seal,hub,spindle',
        notes: 'Clean, inspect races/rollers, repack with high-temp marine/axle grease, and replace grease seals.',
      },
      {
        title: 'Electric Brake Inspection & Adjustment',
        subCategory: 'Running Gear · Electric Brake Shoes / Assemblies',
        intervalKm: 15000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        matchKeywords: 'electric brake,brake shoe,brake magnet,drum,brake adjust',
        notes: 'Measure brake shoe lining thickness, inspect magnets and drums, and adjust star wheels.',
      },
      {
        title: 'Trailer Tire Age, Tread & Lug Torque Check',
        subCategory: 'Tires & Wheels · Lug Torque & Tire Inspection',
        intervalKm: 10000,
        intervalMonths: 6,
        triggerMode: 'whichever_first',
        matchKeywords: 'lug torque,trailer tire,tread,tire inspection,tpms',
        notes: 'Check tread wear, sidewall cracking, DOT age (5-year trailer target), pressure, and lug torque.',
      },
      {
        title: 'Breakaway Battery, 7-Pin Harness & Lights Check',
        subCategory: 'Running Gear · Breakaway Switch & Battery',
        intervalMonths: 12,
        triggerMode: 'time_only',
        matchKeywords: 'breakaway,7-pin,harness,marker light,brake light,wiring',
        notes: 'Pull breakaway pin to verify brake lockup, test breakaway battery charge, and verify all marker/turn/brake lamps.',
      },
      {
        title: 'Coupler, Safety Chains & Hitch Hardware Inspection',
        subCategory: 'Hitch & Frame · Coupler Latch & Jack',
        intervalMonths: 12,
        triggerMode: 'time_only',
        matchKeywords: 'coupler,safety chain,hitch,sway,weight distribution,jack',
        notes: 'Inspect coupler latch wear, tongue jack lubrication, safety chain hooks, and weight-distribution hardware.',
      },
    ],
  },
  {
    id: 'trailer-travel-systems',
    name: 'Travel Trailer Systems Pack',
    manufacturer: 'Travel Trailers & Campers',
    dutyProfile: 'Coach Envelope, Water, Propane & House Battery Care',
    description:
      'Seasonal coach-systems plan for travel trailers and campers: roof sealant checks, water heater anode rod, sanitization/winterization, propane leak testing, and house/solar battery health.',
    recommendedMakes: [],
    assetType: 'trailer',
    trailerTypes: ['travel'],
    items: [
      {
        title: 'Roof & Exterior Sealant Inspection',
        subCategory: 'Exterior · Roof & Lap Sealant (Dicor / Sikaflex)',
        intervalMonths: 6,
        triggerMode: 'time_only',
        matchKeywords: 'roof seal,lap sealant,dicor,sikaflex,caulk,water intrusion',
        notes: 'Inspect roof lap sealant around vents, AC, skylights, and corner moldings every spring and fall.',
      },
      {
        title: 'Water Heater Anode Rod Inspection / Replacement',
        subCategory: 'Plumbing & Water · Water Heater & Anode Rod',
        intervalMonths: 12,
        triggerMode: 'time_only',
        matchKeywords: 'anode,water heater,magnesium rod,flush',
        notes: 'Flush tank sediment and replace sacrificial magnesium/aluminum anode rod if >75% depleted.',
      },
      {
        title: 'Fresh Water System Sanitization & De-Winterizing',
        subCategory: 'Plumbing & Water · Water Pump & Lines',
        intervalMonths: 12,
        triggerMode: 'time_only',
        matchKeywords: 'sanitize,de-winterize,fresh water,water line,bleach flush',
        notes: 'Flush RV antifreeze, sanitize fresh tank and lines, check pump pressure, and replace inline water filter.',
      },
      {
        title: 'Seasonal Winterization & Antifreeze Flush',
        subCategory: 'Plumbing & Water · Winterizing / Antifreeze Flush',
        intervalMonths: 12,
        triggerMode: 'time_only',
        matchKeywords: 'winterize,antifreeze,blow out,bypass,low point drain',
        notes: 'Drain tanks and low-point drains, bypass water heater, and pump -50°C RV antifreeze through all fixtures and traps.',
      },
      {
        title: 'Propane Regulator, Lines & Leak Test',
        subCategory: 'Propane · Propane Regulator / Hoses / Leak Test',
        intervalMonths: 12,
        triggerMode: 'time_only',
        matchKeywords: 'propane,lp,regulator,leak test,pigtail,furnace',
        notes: 'Inspect pigtail hoses, regulator vent, tank recertification dates, and perform soapy-water or drop-pressure leak test.',
      },
      {
        title: 'House Battery / Solar Terminals & State of Health',
        subCategory: 'Electrical · House Battery / Lithium Upgrade',
        intervalMonths: 6,
        triggerMode: 'time_only',
        matchKeywords: 'house battery,agm,lifepo4,lithium,solar,converter,battery health',
        notes: 'Clean terminals, verify resting voltage / BMS state of health, and confirm converter/solar charge profile.',
      },
    ],
  },
];

export const TRAILER_CORE_PRESET_ID = 'trailer-running-gear-core';
export const TRAILER_TRAVEL_SYSTEMS_PRESET_ID = 'trailer-travel-systems';

export const TOYOTA_STANDARD_PRESET_ID = 'toyota-truck-suv';
export const TOYOTA_SEVERE_PRESET_ID = 'toyota-truck-suv-severe';
export const TOYOTA_4RUNNER_STANDARD_PRESET_ID = 'toyota-4runner-v6';
export const TOYOTA_4RUNNER_SEVERE_PRESET_ID = 'toyota-4runner-v6-severe';

export function getMaintenancePresetsForVehicle(
  vehicle?: Vehicle | null
): MaintenancePlanPreset[] {
  if (vehicle?.vehicleType === 'trailer') {
    const tType = vehicle.trailerType ?? 'travel';
    return MANUFACTURER_MAINTENANCE_PRESETS.filter(
      (preset) =>
        preset.assetType === 'trailer' &&
        (!preset.trailerTypes || preset.trailerTypes.includes(tType))
    );
  }
  return MANUFACTURER_MAINTENANCE_PRESETS.filter(
    (preset) => (preset.assetType ?? 'vehicle') === 'vehicle'
  );
}

export function isToyotaOrLexusVehicle(vehicle?: Vehicle | null): boolean {
  if (!vehicle || vehicle.vehicleType === 'trailer') return false;
  const makeLower = `${vehicle.make || ''} ${vehicle.name || ''}`.toLowerCase();
  return makeLower.includes('toyota') || makeLower.includes('lexus');
}

export function isLegacy4RunnerOrV6Toyota(vehicle?: Vehicle | null): boolean {
  if (!vehicle || vehicle.vehicleType === 'trailer') return false;
  const text = `${vehicle.make || ''} ${vehicle.model || ''} ${vehicle.name || ''}`.toLowerCase();
  const is4RunnerOrFj = text.includes('4runner') || text.includes('fj cruiser');
  return is4RunnerOrFj && (vehicle.year || 2025) <= 2024;
}

export function getToyotaDutyPair(
  vehicle?: Vehicle | null,
  activePresetId?: string | null
): {
  standard: MaintenancePlanPreset;
  severe: MaintenancePlanPreset;
  standardLabel: string;
  severeLabel: string;
} | null {
  if (vehicle?.vehicleType === 'trailer') return null;
  const is4RunnerActive =
    activePresetId === TOYOTA_4RUNNER_STANDARD_PRESET_ID ||
    activePresetId === TOYOTA_4RUNNER_SEVERE_PRESET_ID;
  const isModernActive =
    activePresetId === TOYOTA_STANDARD_PRESET_ID || activePresetId === TOYOTA_SEVERE_PRESET_ID;

  if (!isToyotaOrLexusVehicle(vehicle) && !is4RunnerActive && !isModernActive) {
    return null;
  }

  const use4Runner = is4RunnerActive || (!isModernActive && isLegacy4RunnerOrV6Toyota(vehicle));

  const standardId = use4Runner ? TOYOTA_4RUNNER_STANDARD_PRESET_ID : TOYOTA_STANDARD_PRESET_ID;
  const severeId = use4Runner ? TOYOTA_4RUNNER_SEVERE_PRESET_ID : TOYOTA_SEVERE_PRESET_ID;
  const standard = MANUFACTURER_MAINTENANCE_PRESETS.find((p) => p.id === standardId);
  const severe = MANUFACTURER_MAINTENANCE_PRESETS.find((p) => p.id === severeId);
  if (!standard || !severe) return null;

  return {
    standard,
    severe,
    standardLabel: use4Runner ? 'Standard (8,000 km oil)' : 'Standard (16,000 km oil)',
    severeLabel: use4Runner ? 'Severe Duty (5,000 km oil)' : 'Severe Duty (8,000 km oil)',
  };
}

export function isPresetRecommendedForVehicle(
  preset: MaintenancePlanPreset,
  vehicle?: Vehicle | null
): boolean {
  if (!vehicle) return false;
  const isTrailer = vehicle.vehicleType === 'trailer';
  const presetIsTrailer = preset.assetType === 'trailer';
  if (isTrailer !== presetIsTrailer) return false;

  if (isTrailer) {
    const tType = vehicle.trailerType ?? 'travel';
    return !preset.trailerTypes || preset.trailerTypes.includes(tType);
  }

  if (preset.recommendedMakes.length === 0) return false;
  const makeLower = `${vehicle.make || ''} ${vehicle.name || ''}`.toLowerCase();
  if (!preset.recommendedMakes.some((m) => makeLower.includes(m))) return false;

  // Match 5th-gen 4Runner specifically to 4Runner presets vs modern Tundra/SUV presets
  if (isToyotaOrLexusVehicle(vehicle)) {
    const is4Runner = isLegacy4RunnerOrV6Toyota(vehicle);
    if (is4Runner) {
      return (
        preset.id === TOYOTA_4RUNNER_STANDARD_PRESET_ID ||
        preset.id === TOYOTA_4RUNNER_SEVERE_PRESET_ID
      );
    }
    return preset.id === TOYOTA_STANDARD_PRESET_ID || preset.id === TOYOTA_SEVERE_PRESET_ID;
  }

  return true;
}

export function suggestPresetForVehicle(vehicle?: Vehicle | null): MaintenancePlanPreset {
  const candidates = getMaintenancePresetsForVehicle(vehicle);
  if (!vehicle) return candidates[0] || MANUFACTURER_MAINTENANCE_PRESETS[0];
  const matched = candidates.find((preset) => isPresetRecommendedForVehicle(preset, vehicle));
  return matched || candidates[0] || MANUFACTURER_MAINTENANCE_PRESETS[0];
}
