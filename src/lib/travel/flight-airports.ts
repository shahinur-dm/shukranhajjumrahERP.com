/**
 * Curated airport directory used by the Flight List module.
 * Codes, countries and IANA timezones; extend this list as routes are added.
 */
export type FlightAirport = {
  code: string;
  name: string;
  city: string;
  country: string;
  timezone: string;
};

export const FLIGHT_AIRPORTS: FlightAirport[] = [
  { code: "DAC", name: "Hazrat Shahjalal International Airport", city: "Dhaka", country: "Bangladesh", timezone: "Asia/Dhaka" },
  { code: "CXB", name: "Cox's Bazar Airport", city: "Cox's Bazar", country: "Bangladesh", timezone: "Asia/Dhaka" },
  { code: "ZYL", name: "Osmani International Airport", city: "Sylhet", country: "Bangladesh", timezone: "Asia/Dhaka" },
  { code: "JED", name: "King Abdulaziz International Airport", city: "Jeddah", country: "Saudi Arabia", timezone: "Asia/Riyadh" },
  { code: "MED", name: "Prince Mohammad Bin Abdulaziz Airport", city: "Madinah", country: "Saudi Arabia", timezone: "Asia/Riyadh" },
  { code: "RUH", name: "King Khalid International Airport", city: "Riyadh", country: "Saudi Arabia", timezone: "Asia/Riyadh" },
  { code: "DXB", name: "Dubai International Airport", city: "Dubai", country: "United Arab Emirates", timezone: "Asia/Dubai" },
  { code: "SHJ", name: "Sharjah International Airport", city: "Sharjah", country: "United Arab Emirates", timezone: "Asia/Dubai" },
  { code: "AUH", name: "Zayed International Airport", city: "Abu Dhabi", country: "United Arab Emirates", timezone: "Asia/Dubai" },
  { code: "DOH", name: "Hamad International Airport", city: "Doha", country: "Qatar", timezone: "Asia/Qatar" },
  { code: "KWI", name: "Kuwait International Airport", city: "Kuwait City", country: "Kuwait", timezone: "Asia/Kuwait" },
  { code: "BAH", name: "Bahrain International Airport", city: "Manama", country: "Bahrain", timezone: "Asia/Bahrain" },
  { code: "MCT", name: "Muscat International Airport", city: "Muscat", country: "Oman", timezone: "Asia/Muscat" },
  { code: "AMM", name: "Queen Alia International Airport", city: "Amman", country: "Jordan", timezone: "Asia/Amman" },
  { code: "IST", name: "Istanbul Airport", city: "Istanbul", country: "Turkey", timezone: "Europe/Istanbul" },
  { code: "SAW", name: "Sabiha Gokcen International Airport", city: "Istanbul", country: "Turkey", timezone: "Europe/Istanbul" },
  { code: "CAI", name: "Cairo International Airport", city: "Cairo", country: "Egypt", timezone: "Africa/Cairo" },
  { code: "KUL", name: "Kuala Lumpur International Airport", city: "Kuala Lumpur", country: "Malaysia", timezone: "Asia/Kuala_Lumpur" },
  { code: "SIN", name: "Changi Airport", city: "Singapore", country: "Singapore", timezone: "Asia/Singapore" },
  { code: "BKK", name: "Suvarnabhumi Airport", city: "Bangkok", country: "Thailand", timezone: "Asia/Bangkok" },
  { code: "DEL", name: "Indira Gandhi International Airport", city: "Delhi", country: "India", timezone: "Asia/Kolkata" },
  { code: "CCU", name: "Netaji Subhas Chandra Bose International Airport", city: "Kolkata", country: "India", timezone: "Asia/Kolkata" },
  { code: "KHI", name: "Jinnah International Airport", city: "Karachi", country: "Pakistan", timezone: "Asia/Karachi" },
  { code: "LHE", name: "Allama Iqbal International Airport", city: "Lahore", country: "Pakistan", timezone: "Asia/Karachi" },
  { code: "ISB", name: "Islamabad International Airport", city: "Islamabad", country: "Pakistan", timezone: "Asia/Karachi" },
];

export function findFlightAirport(code: string | undefined | null): FlightAirport | null {
  const key = String(code || "").trim().toUpperCase();
  if (!key) return null;
  return FLIGHT_AIRPORTS.find((a) => a.code === key) || null;
}

export const FLIGHT_AIRPORT_COUNTRIES: string[] = Array.from(
  new Set(FLIGHT_AIRPORTS.map((a) => a.country)),
).sort();
