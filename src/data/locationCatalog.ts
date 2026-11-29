import { haversineDistanceMeters } from '../utils/telemetry';

export interface KnownLocation {
  city: string;
  region: string; // 2-letter Canadian province/territory or US state code
  country: 'CA' | 'US';
  lat: number;
  lon: number;
  aliases?: string[];
}

export interface ResolvedLocation {
  city: string;
  region: string;
  country: string;
  label: string;
  latitude: number;
  longitude: number;
  source: 'catalog' | 'online';
}

export const REGION_OPTIONS: { code: string; name: string; country: 'CA' | 'US' }[] = [
  // Canadian Provinces & Territories
  { code: 'BC', name: 'British Columbia', country: 'CA' },
  { code: 'AB', name: 'Alberta', country: 'CA' },
  { code: 'SK', name: 'Saskatchewan', country: 'CA' },
  { code: 'MB', name: 'Manitoba', country: 'CA' },
  { code: 'ON', name: 'Ontario', country: 'CA' },
  { code: 'QC', name: 'Quebec', country: 'CA' },
  { code: 'NB', name: 'New Brunswick', country: 'CA' },
  { code: 'NS', name: 'Nova Scotia', country: 'CA' },
  { code: 'PE', name: 'Prince Edward Island', country: 'CA' },
  { code: 'NL', name: 'Newfoundland and Labrador', country: 'CA' },
  { code: 'YT', name: 'Yukon', country: 'CA' },
  { code: 'NT', name: 'Northwest Territories', country: 'CA' },
  { code: 'NU', name: 'Nunavut', country: 'CA' },
  // US Border & Major Road-Trip States
  { code: 'WA', name: 'Washington', country: 'US' },
  { code: 'OR', name: 'Oregon', country: 'US' },
  { code: 'CA', name: 'California', country: 'US' },
  { code: 'ID', name: 'Idaho', country: 'US' },
  { code: 'MT', name: 'Montana', country: 'US' },
  { code: 'AK', name: 'Alaska', country: 'US' },
  { code: 'NV', name: 'Nevada', country: 'US' },
  { code: 'AZ', name: 'Arizona', country: 'US' },
  { code: 'UT', name: 'Utah', country: 'US' },
  { code: 'CO', name: 'Colorado', country: 'US' },
  { code: 'WY', name: 'Wyoming', country: 'US' },
  { code: 'ND', name: 'North Dakota', country: 'US' },
  { code: 'MN', name: 'Minnesota', country: 'US' },
  { code: 'WI', name: 'Wisconsin', country: 'US' },
  { code: 'MI', name: 'Michigan', country: 'US' },
  { code: 'IL', name: 'Illinois', country: 'US' },
  { code: 'OH', name: 'Ohio', country: 'US' },
  { code: 'NY', name: 'New York', country: 'US' },
  { code: 'VT', name: 'Vermont', country: 'US' },
  { code: 'NH', name: 'New Hampshire', country: 'US' },
  { code: 'ME', name: 'Maine', country: 'US' },
  { code: 'MA', name: 'Massachusetts', country: 'US' },
  { code: 'PA', name: 'Pennsylvania', country: 'US' },
  { code: 'TX', name: 'Texas', country: 'US' },
  { code: 'FL', name: 'Florida', country: 'US' },
];

const REGION_ALIAS_MAP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const r of REGION_OPTIONS) {
    map[r.code.toLowerCase()] = r.code;
    map[r.name.toLowerCase()] = r.code;
  }
  map['b.c.'] = 'BC';
  map['b.c'] = 'BC';
  map['alta'] = 'AB';
  map['alta.'] = 'AB';
  map['sask'] = 'SK';
  map['sask.'] = 'SK';
  map['man'] = 'MB';
  map['man.'] = 'MB';
  map['ont'] = 'ON';
  map['ont.'] = 'ON';
  map['que'] = 'QC';
  map['que.'] = 'QC';
  map['québec'] = 'QC';
  map['pei'] = 'PE';
  map['p.e.i.'] = 'PE';
  map['nfld'] = 'NL';
  map['newfoundland'] = 'NL';
  map['nwt'] = 'NT';
  map['yukon territory'] = 'YT';
  map['wash'] = 'WA';
  map['wash.'] = 'WA';
  map['calif'] = 'CA';
  return map;
})();

export function normalizeRegionCode(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return REGION_ALIAS_MAP[cleaned] || raw.trim().toUpperCase().slice(0, 24);
}

// Built-in offline North American city catalog for instant GPS fallback & reverse recognition
export const KNOWN_LOCATIONS: KnownLocation[] = [
  // British Columbia — Lower Mainland & Fraser Valley
  { city: 'Vancouver', region: 'BC', country: 'CA', lat: 49.2827, lon: -123.1207 },
  { city: 'Burnaby', region: 'BC', country: 'CA', lat: 49.2488, lon: -122.9805 },
  { city: 'Surrey', region: 'BC', country: 'CA', lat: 49.1913, lon: -122.849 },
  { city: 'Richmond', region: 'BC', country: 'CA', lat: 49.1666, lon: -123.1336 },
  { city: 'Coquitlam', region: 'BC', country: 'CA', lat: 49.2838, lon: -122.7932 },
  { city: 'Port Coquitlam', region: 'BC', country: 'CA', lat: 49.2628, lon: -122.7811 },
  { city: 'Port Moody', region: 'BC', country: 'CA', lat: 49.2849, lon: -122.8678 },
  { city: 'New Westminster', region: 'BC', country: 'CA', lat: 49.2057, lon: -122.911 },
  { city: 'North Vancouver', region: 'BC', country: 'CA', lat: 49.32, lon: -123.0724 },
  { city: 'West Vancouver', region: 'BC', country: 'CA', lat: 49.327, lon: -123.1662 },
  { city: 'Delta', region: 'BC', country: 'CA', lat: 49.0847, lon: -123.0587 },
  { city: 'White Rock', region: 'BC', country: 'CA', lat: 49.0253, lon: -122.8029 },
  { city: 'Langley', region: 'BC', country: 'CA', lat: 49.1044, lon: -122.6604 },
  { city: 'Maple Ridge', region: 'BC', country: 'CA', lat: 49.2193, lon: -122.5984 },
  { city: 'Pitt Meadows', region: 'BC', country: 'CA', lat: 49.2333, lon: -122.6833 },
  { city: 'Mission', region: 'BC', country: 'CA', lat: 49.1329, lon: -122.3112 },
  { city: 'Abbotsford', region: 'BC', country: 'CA', lat: 49.0504, lon: -122.3045 },
  { city: 'Chilliwack', region: 'BC', country: 'CA', lat: 49.1579, lon: -121.9515 },
  { city: 'Agassiz', region: 'BC', country: 'CA', lat: 49.2397, lon: -121.7654 },
  { city: 'Harrison Hot Springs', region: 'BC', country: 'CA', lat: 49.3025, lon: -121.7852 },
  { city: 'Hope', region: 'BC', country: 'CA', lat: 49.3858, lon: -121.4419 },
  // BC — Sea to Sky & Sunshine Coast
  { city: 'Squamish', region: 'BC', country: 'CA', lat: 49.7016, lon: -123.1558 },
  { city: 'Whistler', region: 'BC', country: 'CA', lat: 50.1163, lon: -122.9574 },
  { city: 'Pemberton', region: 'BC', country: 'CA', lat: 50.3198, lon: -122.8058 },
  { city: 'Gibsons', region: 'BC', country: 'CA', lat: 49.4029, lon: -123.5037 },
  { city: 'Sechelt', region: 'BC', country: 'CA', lat: 49.4742, lon: -123.7545 },
  { city: 'Powell River', region: 'BC', country: 'CA', lat: 49.8352, lon: -124.5247 },
  // BC — Vancouver Island
  { city: 'Victoria', region: 'BC', country: 'CA', lat: 48.4284, lon: -123.3656 },
  { city: 'Langford', region: 'BC', country: 'CA', lat: 48.4506, lon: -123.5058 },
  { city: 'Sidney', region: 'BC', country: 'CA', lat: 48.6506, lon: -123.3986 },
  { city: 'Sooke', region: 'BC', country: 'CA', lat: 48.3747, lon: -123.7276 },
  { city: 'Duncan', region: 'BC', country: 'CA', lat: 48.7787, lon: -123.7079 },
  { city: 'Ladysmith', region: 'BC', country: 'CA', lat: 48.9975, lon: -123.8168 },
  { city: 'Nanaimo', region: 'BC', country: 'CA', lat: 49.1659, lon: -123.9401 },
  { city: 'Parksville', region: 'BC', country: 'CA', lat: 49.3199, lon: -124.3156 },
  { city: 'Qualicum Beach', region: 'BC', country: 'CA', lat: 49.3547, lon: -124.4426 },
  { city: 'Port Alberni', region: 'BC', country: 'CA', lat: 49.2339, lon: -124.8055 },
  { city: 'Tofino', region: 'BC', country: 'CA', lat: 49.153, lon: -125.9066 },
  { city: 'Ucluelet', region: 'BC', country: 'CA', lat: 48.9422, lon: -125.5461 },
  { city: 'Courtenay', region: 'BC', country: 'CA', lat: 49.6879, lon: -124.9944 },
  { city: 'Comox', region: 'BC', country: 'CA', lat: 49.6733, lon: -124.928 },
  { city: 'Campbell River', region: 'BC', country: 'CA', lat: 50.0331, lon: -125.2733 },
  { city: 'Port Hardy', region: 'BC', country: 'CA', lat: 50.7224, lon: -127.4931 },
  // BC — Thompson-Okanagan, Kootenays & Northern BC
  { city: 'Merritt', region: 'BC', country: 'CA', lat: 50.1113, lon: -120.7862 },
  { city: 'Princeton', region: 'BC', country: 'CA', lat: 49.4587, lon: -120.5067 },
  { city: 'Kamloops', region: 'BC', country: 'CA', lat: 50.6745, lon: -120.3273 },
  { city: 'Kelowna', region: 'BC', country: 'CA', lat: 49.888, lon: -119.496 },
  { city: 'West Kelowna', region: 'BC', country: 'CA', lat: 49.8625, lon: -119.5833 },
  { city: 'Penticton', region: 'BC', country: 'CA', lat: 49.4991, lon: -119.5937 },
  { city: 'Osoyoos', region: 'BC', country: 'CA', lat: 49.0323, lon: -119.4682 },
  { city: 'Oliver', region: 'BC', country: 'CA', lat: 49.1823, lon: -119.5504 },
  { city: 'Vernon', region: 'BC', country: 'CA', lat: 50.267, lon: -119.272 },
  { city: 'Salmon Arm', region: 'BC', country: 'CA', lat: 50.7001, lon: -119.2838 },
  { city: 'Sicamous', region: 'BC', country: 'CA', lat: 50.8364, lon: -118.9722 },
  { city: 'Revelstoke', region: 'BC', country: 'CA', lat: 50.9981, lon: -118.1957 },
  { city: 'Golden', region: 'BC', country: 'CA', lat: 51.2967, lon: -116.9631 },
  { city: 'Radium Hot Springs', region: 'BC', country: 'CA', lat: 50.6203, lon: -116.0734 },
  { city: 'Invermere', region: 'BC', country: 'CA', lat: 50.5064, lon: -116.0297 },
  { city: 'Cranbrook', region: 'BC', country: 'CA', lat: 49.5129, lon: -115.7694 },
  { city: 'Kimberley', region: 'BC', country: 'CA', lat: 49.6698, lon: -115.9775 },
  { city: 'Fernie', region: 'BC', country: 'CA', lat: 49.504, lon: -115.0631 },
  { city: 'Creston', region: 'BC', country: 'CA', lat: 49.0955, lon: -116.5135 },
  { city: 'Nelson', region: 'BC', country: 'CA', lat: 49.4928, lon: -117.2948 },
  { city: 'Castlegar', region: 'BC', country: 'CA', lat: 49.323, lon: -117.662 },
  { city: 'Trail', region: 'BC', country: 'CA', lat: 49.095, lon: -117.7117 },
  { city: 'Grand Forks', region: 'BC', country: 'CA', lat: 49.0334, lon: -118.44 },
  { city: 'Cache Creek', region: 'BC', country: 'CA', lat: 50.8105, lon: -121.3249 },
  { city: 'Lillooet', region: 'BC', country: 'CA', lat: 50.686, lon: -121.9369 },
  { city: '100 Mile House', region: 'BC', country: 'CA', lat: 51.642, lon: -121.296 },
  { city: 'Williams Lake', region: 'BC', country: 'CA', lat: 52.1417, lon: -122.1417 },
  { city: 'Quesnel', region: 'BC', country: 'CA', lat: 52.9784, lon: -122.4927 },
  { city: 'Prince George', region: 'BC', country: 'CA', lat: 53.9171, lon: -122.7497 },
  { city: 'Valemount', region: 'BC', country: 'CA', lat: 52.8312, lon: -119.2644 },
  { city: 'Clearwater', region: 'BC', country: 'CA', lat: 51.649, lon: -120.0397 },
  { city: 'Vanderhoof', region: 'BC', country: 'CA', lat: 54.014, lon: -124.0091 },
  { city: 'Burns Lake', region: 'BC', country: 'CA', lat: 54.2305, lon: -125.764 },
  { city: 'Smithers', region: 'BC', country: 'CA', lat: 54.7804, lon: -127.1743 },
  { city: 'Terrace', region: 'BC', country: 'CA', lat: 54.5182, lon: -128.6032 },
  { city: 'Kitimat', region: 'BC', country: 'CA', lat: 54.0523, lon: -128.6537 },
  { city: 'Prince Rupert', region: 'BC', country: 'CA', lat: 54.315, lon: -130.3208 },
  { city: 'Dawson Creek', region: 'BC', country: 'CA', lat: 55.7596, lon: -120.2377 },
  { city: 'Chetwynd', region: 'BC', country: 'CA', lat: 55.698, lon: -121.631 },
  { city: 'Mackenzie', region: 'BC', country: 'CA', lat: 55.338, lon: -123.095 },
  { city: 'Fort St. John', region: 'BC', country: 'CA', lat: 56.2465, lon: -120.8476 },
  { city: 'Wonowon', region: 'BC', country: 'CA', lat: 56.736, lon: -121.797 },
  { city: 'Pink Mountain', region: 'BC', country: 'CA', lat: 57.058, lon: -122.521 },
  { city: 'Fort Nelson', region: 'BC', country: 'CA', lat: 58.805, lon: -122.6972 },
  { city: 'Toad River', region: 'BC', country: 'CA', lat: 58.854, lon: -125.237 },
  { city: 'Muncho Lake', region: 'BC', country: 'CA', lat: 58.969, lon: -125.774 },
  {
    city: 'Liard River',
    region: 'BC',
    country: 'CA',
    lat: 59.423,
    lon: -126.105,
    aliases: ['Liard Hot Springs'],
  },
  // BC — Stewart-Cassiar Highway (Hwy 37) Overland Corridor
  { city: 'Kitwanga', region: 'BC', country: 'CA', lat: 55.107, lon: -128.057 },
  { city: 'Meziadin Junction', region: 'BC', country: 'CA', lat: 56.103, lon: -129.299 },
  { city: 'Stewart', region: 'BC', country: 'CA', lat: 55.936, lon: -129.989 },
  { city: 'Iskut', region: 'BC', country: 'CA', lat: 57.844, lon: -129.985 },
  { city: 'Dease Lake', region: 'BC', country: 'CA', lat: 58.436, lon: -130.001 },
  { city: 'Jade City', region: 'BC', country: 'CA', lat: 59.254, lon: -129.622 },
  { city: 'Good Hope Lake', region: 'BC', country: 'CA', lat: 59.286, lon: -129.276 },

  // Alberta
  { city: 'Calgary', region: 'AB', country: 'CA', lat: 51.0447, lon: -114.0719 },
  { city: 'Edmonton', region: 'AB', country: 'CA', lat: 53.5461, lon: -113.4938 },
  { city: 'Banff', region: 'AB', country: 'CA', lat: 51.1784, lon: -115.5708 },
  { city: 'Canmore', region: 'AB', country: 'CA', lat: 51.0884, lon: -115.3479 },
  { city: 'Lake Louise', region: 'AB', country: 'CA', lat: 51.4254, lon: -116.1773 },
  { city: 'Jasper', region: 'AB', country: 'CA', lat: 52.8737, lon: -118.0814 },
  { city: 'Hinton', region: 'AB', country: 'CA', lat: 53.4005, lon: -117.5797 },
  { city: 'Edson', region: 'AB', country: 'CA', lat: 53.5816, lon: -116.4342 },
  { city: 'Red Deer', region: 'AB', country: 'CA', lat: 52.2681, lon: -113.8112 },
  { city: 'Lethbridge', region: 'AB', country: 'CA', lat: 49.6956, lon: -112.8451 },
  { city: 'Medicine Hat', region: 'AB', country: 'CA', lat: 50.0405, lon: -110.6764 },
  { city: 'Grande Prairie', region: 'AB', country: 'CA', lat: 55.1707, lon: -118.7887 },
  { city: 'Fort McMurray', region: 'AB', country: 'CA', lat: 56.7267, lon: -111.379 },
  { city: 'Airdrie', region: 'AB', country: 'CA', lat: 51.2917, lon: -114.0144 },
  { city: 'Cochrane', region: 'AB', country: 'CA', lat: 51.189, lon: -114.4675 },
  { city: 'Okotoks', region: 'AB', country: 'CA', lat: 50.7255, lon: -113.9749 },
  { city: 'St. Albert', region: 'AB', country: 'CA', lat: 53.6305, lon: -113.6256 },
  { city: 'Sherwood Park', region: 'AB', country: 'CA', lat: 53.5413, lon: -113.3187 },
  { city: 'Leduc', region: 'AB', country: 'CA', lat: 53.2594, lon: -113.5491 },
  { city: 'Lloydminster', region: 'AB', country: 'CA', lat: 53.278, lon: -110.005 },
  { city: 'Brooks', region: 'AB', country: 'CA', lat: 50.5642, lon: -111.8989 },
  { city: 'Drumheller', region: 'AB', country: 'CA', lat: 51.4637, lon: -112.7107 },
  { city: 'Peace River', region: 'AB', country: 'CA', lat: 56.234, lon: -117.289 },
  { city: 'High Level', region: 'AB', country: 'CA', lat: 58.516, lon: -117.136 },

  // Saskatchewan & Manitoba
  { city: 'Saskatoon', region: 'SK', country: 'CA', lat: 52.1579, lon: -106.6702 },
  { city: 'Regina', region: 'SK', country: 'CA', lat: 50.4452, lon: -104.6189 },
  { city: 'Swift Current', region: 'SK', country: 'CA', lat: 50.2881, lon: -107.7939 },
  { city: 'Moose Jaw', region: 'SK', country: 'CA', lat: 50.3934, lon: -105.5519 },
  { city: 'Prince Albert', region: 'SK', country: 'CA', lat: 53.2033, lon: -105.7531 },
  { city: 'Yorkton', region: 'SK', country: 'CA', lat: 51.2139, lon: -102.4628 },
  { city: 'North Battleford', region: 'SK', country: 'CA', lat: 52.7575, lon: -108.2861 },
  { city: 'Winnipeg', region: 'MB', country: 'CA', lat: 49.8951, lon: -97.1384 },
  { city: 'Brandon', region: 'MB', country: 'CA', lat: 49.8485, lon: -99.95 },
  { city: 'Portage la Prairie', region: 'MB', country: 'CA', lat: 49.9728, lon: -98.2926 },
  { city: 'Steinbach', region: 'MB', country: 'CA', lat: 49.5258, lon: -96.6845 },
  { city: 'Thompson', region: 'MB', country: 'CA', lat: 55.7435, lon: -97.8558 },

  // Ontario
  { city: 'Toronto', region: 'ON', country: 'CA', lat: 43.6532, lon: -79.3832 },
  { city: 'Ottawa', region: 'ON', country: 'CA', lat: 45.4215, lon: -75.6972 },
  { city: 'Mississauga', region: 'ON', country: 'CA', lat: 43.589, lon: -79.6441 },
  { city: 'Brampton', region: 'ON', country: 'CA', lat: 43.7315, lon: -79.7624 },
  { city: 'Hamilton', region: 'ON', country: 'CA', lat: 43.2557, lon: -79.8711 },
  { city: 'London', region: 'ON', country: 'CA', lat: 42.9849, lon: -81.2453 },
  { city: 'Kitchener', region: 'ON', country: 'CA', lat: 43.4516, lon: -80.4925 },
  { city: 'Waterloo', region: 'ON', country: 'CA', lat: 43.4643, lon: -80.5204 },
  { city: 'Guelph', region: 'ON', country: 'CA', lat: 43.5448, lon: -80.2482 },
  { city: 'Windsor', region: 'ON', country: 'CA', lat: 42.3149, lon: -83.0364 },
  { city: 'Kingston', region: 'ON', country: 'CA', lat: 44.2312, lon: -76.486 },
  { city: 'Barrie', region: 'ON', country: 'CA', lat: 44.3894, lon: -79.6903 },
  { city: 'Niagara Falls', region: 'ON', country: 'CA', lat: 43.0896, lon: -79.0849 },
  { city: 'St. Catharines', region: 'ON', country: 'CA', lat: 43.1594, lon: -79.2469 },
  { city: 'Oshawa', region: 'ON', country: 'CA', lat: 43.8971, lon: -78.8658 },
  { city: 'Peterborough', region: 'ON', country: 'CA', lat: 44.3091, lon: -78.3197 },
  { city: 'Sudbury', region: 'ON', country: 'CA', lat: 46.4917, lon: -80.993 },
  { city: 'North Bay', region: 'ON', country: 'CA', lat: 46.3091, lon: -79.4608 },
  { city: 'Sault Ste. Marie', region: 'ON', country: 'CA', lat: 46.5219, lon: -84.3461 },
  { city: 'Thunder Bay', region: 'ON', country: 'CA', lat: 48.3809, lon: -89.2477 },
  { city: 'Kenora', region: 'ON', country: 'CA', lat: 49.767, lon: -94.4894 },
  { city: 'Timmins', region: 'ON', country: 'CA', lat: 48.4758, lon: -81.3305 },

  // Quebec & Atlantic Canada & Territories
  { city: 'Montreal', region: 'QC', country: 'CA', lat: 45.5017, lon: -73.5673 },
  { city: 'Quebec City', region: 'QC', country: 'CA', lat: 46.8139, lon: -71.208 },
  { city: 'Gatineau', region: 'QC', country: 'CA', lat: 45.4765, lon: -75.7013 },
  { city: 'Sherbrooke', region: 'QC', country: 'CA', lat: 45.4042, lon: -71.8929 },
  { city: 'Trois-Rivieres', region: 'QC', country: 'CA', lat: 46.3432, lon: -72.5419 },
  { city: 'Moncton', region: 'NB', country: 'CA', lat: 46.0878, lon: -64.7782 },
  { city: 'Saint John', region: 'NB', country: 'CA', lat: 45.2733, lon: -66.0633 },
  { city: 'Fredericton', region: 'NB', country: 'CA', lat: 45.9636, lon: -66.6431 },
  { city: 'Halifax', region: 'NS', country: 'CA', lat: 44.6488, lon: -63.5752 },
  { city: 'Sydney', region: 'NS', country: 'CA', lat: 46.1368, lon: -60.1942 },
  { city: 'Truro', region: 'NS', country: 'CA', lat: 45.3647, lon: -63.2799 },
  { city: 'Charlottetown', region: 'PE', country: 'CA', lat: 46.2382, lon: -63.1311 },
  { city: "St. John's", region: 'NL', country: 'CA', lat: 47.5615, lon: -52.7126 },
  { city: 'Corner Brook', region: 'NL', country: 'CA', lat: 48.9489, lon: -57.9522 },
  // Yukon — Alaska Highway, Klondike & Dempster Highway Corridors
  { city: 'Whitehorse', region: 'YT', country: 'CA', lat: 60.7212, lon: -135.0568 },
  { city: 'Watson Lake', region: 'YT', country: 'CA', lat: 60.0633, lon: -128.7089 },
  { city: 'Teslin', region: 'YT', country: 'CA', lat: 60.168, lon: -132.722 },
  { city: 'Johnsons Crossing', region: 'YT', country: 'CA', lat: 60.487, lon: -133.297 },
  { city: 'Carcross', region: 'YT', country: 'CA', lat: 60.169, lon: -134.703 },
  { city: 'Haines Junction', region: 'YT', country: 'CA', lat: 60.752, lon: -137.511 },
  {
    city: 'Destruction Bay',
    region: 'YT',
    country: 'CA',
    lat: 61.252,
    lon: -138.806,
    aliases: ['Kluane Lake', 'Kluane Lake / Destruction Bay'],
  },
  {
    city: 'Burwash Landing',
    region: 'YT',
    country: 'CA',
    lat: 61.356,
    lon: -139.0,
    aliases: ['Kluane Lake'],
  },
  { city: 'Beaver Creek', region: 'YT', country: 'CA', lat: 62.382, lon: -140.876 },
  { city: 'Carmacks', region: 'YT', country: 'CA', lat: 62.091, lon: -136.286 },
  { city: 'Faro', region: 'YT', country: 'CA', lat: 62.229, lon: -133.356 },
  { city: 'Ross River', region: 'YT', country: 'CA', lat: 61.981, lon: -132.444 },
  { city: 'Pelly Crossing', region: 'YT', country: 'CA', lat: 62.825, lon: -136.583 },
  { city: 'Stewart Crossing', region: 'YT', country: 'CA', lat: 63.382, lon: -136.682 },
  { city: 'Mayo', region: 'YT', country: 'CA', lat: 63.593, lon: -135.896 },
  {
    city: 'Dempster Corner',
    region: 'YT',
    country: 'CA',
    lat: 63.991,
    lon: -138.758,
    aliases: ['Klondike River Lodge', 'Dempster Junction'],
  },
  { city: 'Dawson City', region: 'YT', country: 'CA', lat: 64.0601, lon: -139.4333 },
  {
    city: 'Eagle Plains',
    region: 'YT',
    country: 'CA',
    lat: 66.373,
    lon: -136.718,
    aliases: ['Eagle Plains Lodge', 'Dempster Highway'],
  },

  // Northwest Territories & Arctic / Dempster Communities
  { city: 'Fort McPherson', region: 'NT', country: 'CA', lat: 67.436, lon: -134.881 },
  {
    city: 'Tsiigehtchic',
    region: 'NT',
    country: 'CA',
    lat: 67.441,
    lon: -133.745,
    aliases: ['Arctic Red River'],
  },
  { city: 'Inuvik', region: 'NT', country: 'CA', lat: 68.36, lon: -133.72 },
  {
    city: 'Tuktoyaktuk',
    region: 'NT',
    country: 'CA',
    lat: 69.445,
    lon: -133.034,
    aliases: ['Tuk', 'Arctic Ocean'],
  },
  { city: 'Yellowknife', region: 'NT', country: 'CA', lat: 62.454, lon: -114.3718 },
  { city: 'Hay River', region: 'NT', country: 'CA', lat: 60.816, lon: -115.799 },
  { city: 'Enterprise', region: 'NT', country: 'CA', lat: 60.556, lon: -116.144 },
  { city: 'Fort Providence', region: 'NT', country: 'CA', lat: 61.355, lon: -117.659 },
  { city: 'Fort Simpson', region: 'NT', country: 'CA', lat: 61.863, lon: -121.354 },
  { city: 'Norman Wells', region: 'NT', country: 'CA', lat: 65.282, lon: -126.832 },
  { city: 'Iqaluit', region: 'NU', country: 'CA', lat: 63.7467, lon: -68.517 },

  // US Border & Road-Trip Corridors
  { city: 'Blaine', region: 'WA', country: 'US', lat: 48.9937, lon: -122.7471 },
  { city: 'Lynden', region: 'WA', country: 'US', lat: 48.9465, lon: -122.4521 },
  { city: 'Ferndale', region: 'WA', country: 'US', lat: 48.8465, lon: -122.5913 },
  { city: 'Bellingham', region: 'WA', country: 'US', lat: 48.7519, lon: -122.4787 },
  { city: 'Mount Vernon', region: 'WA', country: 'US', lat: 48.4212, lon: -122.3341 },
  { city: 'Everett', region: 'WA', country: 'US', lat: 47.979, lon: -122.2021 },
  { city: 'Seattle', region: 'WA', country: 'US', lat: 47.6062, lon: -122.3321 },
  { city: 'Bellevue', region: 'WA', country: 'US', lat: 47.6101, lon: -122.2015 },
  { city: 'Tacoma', region: 'WA', country: 'US', lat: 47.2529, lon: -122.4443 },
  { city: 'Olympia', region: 'WA', country: 'US', lat: 47.0379, lon: -122.9007 },
  { city: 'Spokane', region: 'WA', country: 'US', lat: 47.6588, lon: -117.426 },
  { city: 'Yakima', region: 'WA', country: 'US', lat: 46.6021, lon: -120.5059 },
  { city: 'Wenatchee', region: 'WA', country: 'US', lat: 47.4235, lon: -120.3103 },
  { city: 'Portland', region: 'OR', country: 'US', lat: 45.5152, lon: -122.6784 },
  { city: 'Bend', region: 'OR', country: 'US', lat: 44.0582, lon: -121.3153 },
  { city: 'Eugene', region: 'OR', country: 'US', lat: 44.0521, lon: -123.0868 },
  { city: 'Medford', region: 'OR', country: 'US', lat: 42.3265, lon: -122.8756 },
  { city: 'Coeur d\'Alene', region: 'ID', country: 'US', lat: 47.6777, lon: -116.7805 },
  { city: 'Sandpoint', region: 'ID', country: 'US', lat: 48.2766, lon: -116.5535 },
  { city: 'Boise', region: 'ID', country: 'US', lat: 43.615, lon: -116.2023 },
  { city: 'Kalispell', region: 'MT', country: 'US', lat: 48.192, lon: -114.3168 },
  { city: 'Whitefish', region: 'MT', country: 'US', lat: 48.4106, lon: -114.3353 },
  { city: 'Missoula', region: 'MT', country: 'US', lat: 46.8721, lon: -113.994 },
  { city: 'Bozeman', region: 'MT', country: 'US', lat: 45.677, lon: -111.0429 },
  { city: 'Great Falls', region: 'MT', country: 'US', lat: 47.5053, lon: -111.3008 },
  { city: 'San Francisco', region: 'CA', country: 'US', lat: 37.7749, lon: -122.4194 },
  { city: 'Sacramento', region: 'CA', country: 'US', lat: 38.5816, lon: -121.4944 },
  { city: 'Los Angeles', region: 'CA', country: 'US', lat: 34.0522, lon: -118.2437 },
  { city: 'San Diego', region: 'CA', country: 'US', lat: 32.7157, lon: -117.1611 },
  { city: 'Las Vegas', region: 'NV', country: 'US', lat: 36.1699, lon: -115.1398 },
  { city: 'Phoenix', region: 'AZ', country: 'US', lat: 33.4484, lon: -112.074 },
  { city: 'Salt Lake City', region: 'UT', country: 'US', lat: 40.7608, lon: -111.891 },
  { city: 'Denver', region: 'CO', country: 'US', lat: 39.7392, lon: -104.9903 },
  // Alaska & Top of the World / Dalton Highway Corridors
  { city: 'Tok', region: 'AK', country: 'US', lat: 63.337, lon: -142.986 },
  { city: 'Chicken', region: 'AK', country: 'US', lat: 64.073, lon: -141.937 },
  { city: 'Delta Junction', region: 'AK', country: 'US', lat: 64.038, lon: -145.732 },
  { city: 'Glennallen', region: 'AK', country: 'US', lat: 62.108, lon: -145.546 },
  { city: 'Valdez', region: 'AK', country: 'US', lat: 61.131, lon: -146.348 },
  { city: 'Haines', region: 'AK', country: 'US', lat: 59.236, lon: -135.445 },
  { city: 'Skagway', region: 'AK', country: 'US', lat: 59.458, lon: -135.314 },
  { city: 'Anchorage', region: 'AK', country: 'US', lat: 61.2181, lon: -149.9003 },
  { city: 'Fairbanks', region: 'AK', country: 'US', lat: 64.8378, lon: -147.7164 },
  { city: 'Coldfoot', region: 'AK', country: 'US', lat: 67.252, lon: -150.177 },
  {
    city: 'Deadhorse',
    region: 'AK',
    country: 'US',
    lat: 70.2,
    lon: -148.459,
    aliases: ['Prudhoe Bay'],
  },
  { city: 'Minneapolis', region: 'MN', country: 'US', lat: 44.9778, lon: -93.265 },
  { city: 'Detroit', region: 'MI', country: 'US', lat: 42.3314, lon: -83.0458 },
  { city: 'Buffalo', region: 'NY', country: 'US', lat: 42.8864, lon: -78.8784 },
  { city: 'New York', region: 'NY', country: 'US', lat: 40.7128, lon: -74.006 },
  { city: 'Boston', region: 'MA', country: 'US', lat: 42.3601, lon: -71.0589 },
];

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits a combined string like "Hope, BC" or "Kamloops BC" or "Banff, Alberta"
 * into normalized { cityQuery, regionCode } parts.
 */
export function parseCityProvinceInput(
  cityInput: string,
  provinceInput = ''
): { cityQuery: string; regionCode: string } {
  let rawCity = cityInput.trim();
  let rawRegion = provinceInput.trim();

  if (rawCity.includes(',')) {
    const parts = rawCity
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    rawCity = parts[0] || '';
    if (!rawRegion && parts[1]) {
      rawRegion = parts[1];
    }
  } else if (!rawRegion) {
    // Detect trailing 2-letter province/state token e.g. "Hope BC" or "Bellingham WA"
    const tokens = rawCity.split(/\s+/);
    if (tokens.length >= 2) {
      const last = tokens[tokens.length - 1];
      const maybeRegion = REGION_ALIAS_MAP[last.toLowerCase()];
      if (maybeRegion) {
        rawRegion = maybeRegion;
        rawCity = tokens.slice(0, -1).join(' ');
      }
    }
  }

  return {
    cityQuery: rawCity.trim(),
    regionCode: normalizeRegionCode(rawRegion),
  };
}

export function formatLocationLabel(city: string, region: string): string {
  const c = city.trim();
  const r = region.trim();
  if (c && r) return `${c}, ${r}`;
  return c || r;
}

export function searchLocationCatalog(
  cityInput: string,
  provinceInput = '',
  limit = 6
): KnownLocation[] {
  const { cityQuery, regionCode } = parseCityProvinceInput(cityInput, provinceInput);
  const normCity = normalizeText(cityQuery);
  const normRegion = regionCode.toLowerCase();

  if (!normCity && !normRegion) return [];

  const scored: { loc: KnownLocation; score: number }[] = [];

  for (const loc of KNOWN_LOCATIONS) {
    const locCity = normalizeText(loc.city);
    const locAliases = (loc.aliases || []).map(normalizeText);
    const locRegion = loc.region.toLowerCase();

    if (normRegion && locRegion !== normRegion && !locRegion.startsWith(normRegion)) {
      continue;
    }

    if (!normCity) {
      scored.push({ loc, score: 10 });
      continue;
    }

    if (locCity === normCity || locAliases.some((a) => a === normCity)) {
      scored.push({ loc, score: normRegion && locRegion === normRegion ? 100 : 90 });
    } else if (locCity.startsWith(normCity) || locAliases.some((a) => a.startsWith(normCity))) {
      scored.push({ loc, score: normRegion && locRegion === normRegion ? 80 : 70 });
    } else if (locCity.includes(normCity) || locAliases.some((a) => a.includes(normCity))) {
      scored.push({ loc, score: 50 });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.loc.city.localeCompare(b.loc.city))
    .slice(0, limit)
    .map((s) => s.loc);
}

function matchesLocationName(loc: KnownLocation, normCity: string, mode: 'exact' | 'prefix'): boolean {
  const candidates = [normalizeText(loc.city), ...(loc.aliases || []).map(normalizeText)];
  return mode === 'exact'
    ? candidates.some((c) => c === normCity)
    : candidates.some((c) => c.startsWith(normCity));
}

export function resolveCityProvinceOffline(
  cityInput: string,
  provinceInput = ''
): ResolvedLocation | null {
  const { cityQuery, regionCode } = parseCityProvinceInput(cityInput, provinceInput);
  const normCity = normalizeText(cityQuery);
  if (!normCity) return null;

  // 1. Exact city/alias + exact region
  if (regionCode) {
    const exactBoth = KNOWN_LOCATIONS.find(
      (loc) => matchesLocationName(loc, normCity, 'exact') && loc.region === regionCode
    );
    if (exactBoth) {
      return {
        city: exactBoth.city,
        region: exactBoth.region,
        country: exactBoth.country,
        label: formatLocationLabel(exactBoth.city, exactBoth.region),
        latitude: exactBoth.lat,
        longitude: exactBoth.lon,
        source: 'catalog',
      };
    }

    // 2. Prefix city/alias match within that region
    const prefixRegion = KNOWN_LOCATIONS.find(
      (loc) => matchesLocationName(loc, normCity, 'prefix') && loc.region === regionCode
    );
    if (prefixRegion) {
      return {
        city: prefixRegion.city,
        region: prefixRegion.region,
        country: prefixRegion.country,
        label: formatLocationLabel(prefixRegion.city, prefixRegion.region),
        latitude: prefixRegion.lat,
        longitude: prefixRegion.lon,
        source: 'catalog',
      };
    }
  } else {
    // 3. Exact city/alias name match when province omitted
    const exactCity = KNOWN_LOCATIONS.find((loc) => matchesLocationName(loc, normCity, 'exact'));
    if (exactCity) {
      return {
        city: exactCity.city,
        region: exactCity.region,
        country: exactCity.country,
        label: formatLocationLabel(exactCity.city, exactCity.region),
        latitude: exactCity.lat,
        longitude: exactCity.lon,
        source: 'catalog',
      };
    }
  }

  return null;
}

/**
 * Generous 25 km offline reverse-geocoding radius so remote highway lodges,
 * ferry landings, and outer town cardlocks resolve cleanly to community names offline.
 */
export const OFFLINE_REVERSE_GEOCODE_RADIUS_KM = 25;

const REVERSE_GEOCODE_CACHE_KEY = 'rigstats_reverse_geocode_cache_v1';
const reverseGeocodeMemoryCache = new Map<string, ResolvedLocation>();
let reverseGeocodeCacheLoaded = false;

function reverseCoordKey(lat: number, lon: number): string {
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

function loadReverseGeocodeCache(): void {
  if (reverseGeocodeCacheLoaded || typeof window === 'undefined') return;
  reverseGeocodeCacheLoaded = true;
  try {
    const raw = window.localStorage.getItem(REVERSE_GEOCODE_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, ResolvedLocation>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.label === 'string' && v.label.trim()) {
        reverseGeocodeMemoryCache.set(k, v);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function saveReverseGeocodeCacheEntry(lat: number, lon: number, resolved: ResolvedLocation): void {
  loadReverseGeocodeCache();
  reverseGeocodeMemoryCache.set(reverseCoordKey(lat, lon), resolved);
  if (typeof window === 'undefined') return;
  try {
    // Cap persisted cache to 250 most recent entries
    const entries = Array.from(reverseGeocodeMemoryCache.entries()).slice(-250);
    const obj: Record<string, ResolvedLocation> = {};
    for (const [k, v] of entries) obj[k] = v;
    window.localStorage.setItem(REVERSE_GEOCODE_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore quota errors
  }
}

/**
 * Detects whether a string is just raw numeric coordinates like "66.373, -136.718".
 */
export function isRawCoordinateLabel(value?: string | null): boolean {
  if (!value) return false;
  return /^\s*-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?\s*$/.test(value);
}

/**
 * Recognizes the nearest city & province/state from latitude/longitude coordinates.
 * Defaults to a generous 25 km Haversine radius for remote overland stops.
 */
export function findNearestKnownCity(
  lat: number,
  lon: number,
  maxDistanceKm = OFFLINE_REVERSE_GEOCODE_RADIUS_KM
): { location: KnownLocation; distanceKm: number; label: string } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  let best: KnownLocation | null = null;
  let bestDistMeters = Infinity;

  for (const loc of KNOWN_LOCATIONS) {
    const dist = haversineDistanceMeters(lat, lon, loc.lat, loc.lon);
    if (dist < bestDistMeters) {
      bestDistMeters = dist;
      best = loc;
    }
  }

  const distanceKm = bestDistMeters / 1000;
  if (!best || distanceKm > maxDistanceKm) return null;

  return {
    location: best,
    distanceKm,
    label: formatLocationLabel(best.city, best.region),
  };
}

/**
 * Synchronous offline coordinate resolver:
 * 1. Matches against the offline location catalog within `maxDistanceKm` (default 25 km).
 * 2. Falls back to any previously cached online reverse-geocode hit for those coordinates.
 */
export function resolveCoordinatesOffline(
  lat: number,
  lon: number,
  maxDistanceKm = OFFLINE_REVERSE_GEOCODE_RADIUS_KM
): ResolvedLocation | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const nearest = findNearestKnownCity(lat, lon, maxDistanceKm);
  if (nearest) {
    return {
      city: nearest.location.city,
      region: nearest.location.region,
      country: nearest.location.country,
      label: nearest.label,
      latitude: lat,
      longitude: lon,
      source: 'catalog',
    };
  }

  loadReverseGeocodeCache();
  const cached = reverseGeocodeMemoryCache.get(reverseCoordKey(lat, lon));
  return cached || null;
}

/**
 * Online reverse-geocoding fallback via OpenStreetMap Nominatim.
 * Gracefully returns null if offline, timed out, or unreachable.
 */
export async function reverseGeocodeOnline(
  lat: number,
  lon: number
): Promise<ResolvedLocation | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 6000);

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat.toFixed(6)
    )}&lon=${encodeURIComponent(lon.toFixed(6))}&zoom=12&addressdetails=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        hamlet?: string;
        municipality?: string;
        locality?: string;
        isolated_dwelling?: string;
        county?: string;
        state?: string;
        province?: string;
        territory?: string;
        country_code?: string;
      };
    };

    const addr = data?.address || {};
    const placeName =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.hamlet ||
      addr.municipality ||
      addr.locality ||
      addr.isolated_dwelling ||
      data?.name ||
      addr.county ||
      '';
    const rawRegion = addr.state || addr.province || addr.territory || '';
    const resolvedRegion = normalizeRegionCode(rawRegion);
    const cleanedPlace = placeName.trim();
    if (!cleanedPlace && !resolvedRegion) return null;

    const label = formatLocationLabel(cleanedPlace, resolvedRegion);
    if (!label) return null;

    const resolved: ResolvedLocation = {
      city: cleanedPlace || resolvedRegion,
      region: resolvedRegion,
      country: (addr.country_code || 'CA').toUpperCase(),
      label,
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lon.toFixed(6)),
      source: 'online',
    };
    saveReverseGeocodeCacheEntry(lat, lon, resolved);
    return resolved;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Unified coordinate-to-place-name resolver:
 * 1. Matches offline against `KNOWN_LOCATIONS` within 25 km (Haversine).
 * 2. Checks persistent reverse-geocode cache (unless `skipCache: true`).
 * 3. When online (`allowOnline !== false`), queries OpenStreetMap Nominatim with graceful fallback.
 */
export async function resolveCoordinatesToPlace(
  lat: number,
  lon: number,
  options?: { allowOnline?: boolean; maxDistanceKm?: number; skipCache?: boolean }
): Promise<ResolvedLocation | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const maxKm = options?.maxDistanceKm ?? OFFLINE_REVERSE_GEOCODE_RADIUS_KM;

  const nearest = findNearestKnownCity(lat, lon, maxKm);
  if (nearest) {
    return {
      city: nearest.location.city,
      region: nearest.location.region,
      country: nearest.location.country,
      label: nearest.label,
      latitude: lat,
      longitude: lon,
      source: 'catalog',
    };
  }

  if (!options?.skipCache) {
    loadReverseGeocodeCache();
    const cached = reverseGeocodeMemoryCache.get(reverseCoordKey(lat, lon));
    if (cached) return cached;
  }

  if (options?.allowOnline === false) return null;
  return reverseGeocodeOnline(lat, lon);
}

/**
 * Online fallback lookup via OpenStreetMap Nominatim for towns not in the offline catalog.
 * Gracefully returns null if offline or unreachable.
 */
export async function lookupCityProvinceOnline(
  cityInput: string,
  provinceInput = ''
): Promise<ResolvedLocation | null> {
  const { cityQuery, regionCode } = parseCityProvinceInput(cityInput, provinceInput);
  if (!cityQuery) return null;

  const regionObj = REGION_OPTIONS.find((r) => r.code === regionCode);
  const queryParts = [cityQuery];
  if (regionObj) {
    queryParts.push(regionObj.name);
    queryParts.push(regionObj.country === 'CA' ? 'Canada' : 'USA');
  } else if (regionCode) {
    queryParts.push(regionCode);
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 6000);

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=3&addressdetails=1&q=${encodeURIComponent(
      queryParts.join(', ')
    )}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;

    const results = (await res.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        municipality?: string;
        hamlet?: string;
        state?: string;
        province?: string;
        country_code?: string;
      };
    }>;

    if (!Array.isArray(results) || results.length === 0) return null;
    const first = results[0];
    const lat = Number(first.lat);
    const lon = Number(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    const addr = first.address || {};
    const resolvedCity =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.municipality ||
      addr.hamlet ||
      cityQuery;
    const rawState = addr.state || addr.province || regionCode;
    const resolvedRegion = normalizeRegionCode(rawState || '');
    const country = (addr.country_code || regionObj?.country || 'CA').toUpperCase();

    return {
      city: resolvedCity,
      region: resolvedRegion,
      country,
      label: formatLocationLabel(resolvedCity, resolvedRegion),
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lon.toFixed(6)),
      source: 'online',
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}
