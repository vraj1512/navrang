// Gujarat districts with their major cities/towns
// This is a starter set — new locations entered by users get saved to DB

const GUJARAT_DISTRICTS = [
  { district: 'Ahmedabad', cities: ['Ahmedabad', 'Sanand', 'Dhandhuka', 'Viramgam', 'Bavla', 'Dholka', 'Mandal', 'Detroj-Rampura'] },
  { district: 'Amreli', cities: ['Amreli', 'Savarkundla', 'Rajula', 'Babra', 'Jafrabad', 'Lathi', 'Dhari', 'Bagasara'] },
  { district: 'Anand', cities: ['Anand', 'Vallabh Vidyanagar', 'Petlad', 'Borsad', 'Khambhat', 'Umreth', 'Sojitra'] },
  { district: 'Aravalli', cities: ['Modasa', 'Bhiloda', 'Bayad', 'Dhansura', 'Malpur', 'Meghraj'] },
  { district: 'Banaskantha', cities: ['Palanpur', 'Deesa', 'Dhanera', 'Tharad', 'Vadgam', 'Dantiwada', 'Amirgadh'] },
  { district: 'Bharuch', cities: ['Bharuch', 'Ankleshwar', 'Jambusar', 'Amod', 'Vagra', 'Jhagadia', 'Valia', 'Hansot'] },
  { district: 'Bhavnagar', cities: ['Bhavnagar', 'Sihor', 'Palitana', 'Botad', 'Gariadhar', 'Mahuva', 'Talaja', 'Ghogha'] },
  { district: 'Botad', cities: ['Botad', 'Gadhada', 'Barwala', 'Ranpur'] },
  { district: 'Chhota Udaipur', cities: ['Chhota Udaipur', 'Bodeli', 'Sankheda', 'Jetpur Pavi', 'Kavant', 'Nasvadi'] },
  { district: 'Dahod', cities: ['Dahod', 'Jhalod', 'Devgadh Baria', 'Limkheda', 'Dhanpur', 'Garbada', 'Fatepura'] },
  { district: 'Dang', cities: ['Ahwa', 'Waghai', 'Subir'] },
  { district: 'Devbhumi Dwarka', cities: ['Dwarka', 'Khambhalia', 'Kalyanpur', 'Bhanvad', 'Okhamandal'] },
  { district: 'Gandhinagar', cities: ['Gandhinagar', 'Kalol', 'Mansa', 'Dehgam'] },
  { district: 'Gir Somnath', cities: ['Veraval', 'Una', 'Kodinar', 'Sutrapada', 'Talala', 'Gir Gadhada'] },
  { district: 'Jamnagar', cities: ['Jamnagar', 'Dhrol', 'Kalavad', 'Lalpur', 'Jamjodhpur', 'Jodia'] },
  { district: 'Junagadh', cities: ['Junagadh', 'Keshod', 'Manavadar', 'Vanthali', 'Mangrol', 'Visavadar', 'Mendarda', 'Bhesan', 'Malia Hatina'] },
  { district: 'Kheda', cities: ['Nadiad', 'Mahudha', 'Thasra', 'Kapadvanj', 'Kathlal', 'Galteshwar', 'Matar', 'Mehmedabad'] },
  { district: 'Kutch', cities: ['Bhuj', 'Gandhidham', 'Anjar', 'Mundra', 'Mandvi', 'Nakhatrana', 'Bhachau', 'Rapar', 'Lakhpat', 'Abdasa'] },
  { district: 'Mahisagar', cities: ['Lunawada', 'Santrampur', 'Kadana', 'Khanpur', 'Virpur', 'Balasinor'] },
  { district: 'Mehsana', cities: ['Mehsana', 'Visnagar', 'Kadi', 'Unjha', 'Vadnagar', 'Patan', 'Sidhpur', 'Chanasma', 'Becharaji'] },
  { district: 'Morbi', cities: ['Morbi', 'Wankaner', 'Tankara', 'Maliya', 'Halvad'] },
  { district: 'Narmada', cities: ['Rajpipla', 'Tilakwada', 'Dediapada', 'Sagbara', 'Garudeshwar'] },
  { district: 'Navsari', cities: ['Navsari', 'Bilimora', 'Gandevi', 'Chikhli', 'Jalalpore', 'Khergam', 'Vansda'] },
  { district: 'Panchmahal', cities: ['Godhra', 'Halol', 'Kalol', 'Shehera', 'Morva Hadaf', 'Jambughoda', 'Ghoghamba'] },
  { district: 'Patan', cities: ['Patan', 'Chanasma', 'Harij', 'Santalpur', 'Sami', 'Radhanpur', 'Shankheshwar'] },
  { district: 'Porbandar', cities: ['Porbandar', 'Kutiyana', 'Ranavav'] },
  { district: 'Rajkot', cities: ['Rajkot', 'Gondal', 'Jetpur', 'Dhoraji', 'Upleta', 'Jasdan', 'Paddhari', 'Lodhika', 'Kotda Sangani', 'Vinchhiya'] },
  { district: 'Sabarkantha', cities: ['Himmatnagar', 'Idar', 'Prantij', 'Talod', 'Khedbrahma', 'Vijaynagar', 'Vadali'] },
  { district: 'Surat', cities: ['Surat', 'Bardoli', 'Olpad', 'Mangrol', 'Mandvi', 'Kamrej', 'Mahuva', 'Palsana', 'Umarpada', 'Choryasi'] },
  { district: 'Surendranagar', cities: ['Surendranagar', 'Wadhwan', 'Limbdi', 'Chotila', 'Dhrangadhra', 'Thangadh', 'Sayla', 'Lakhtar', 'Muli', 'Patdi'] },
  { district: 'Tapi', cities: ['Vyara', 'Songadh', 'Uchchhal', 'Nizar', 'Valod', 'Dolvan', 'Kukarmunda'] },
  { district: 'Vadodara', cities: ['Vadodara', 'Padra', 'Karjan', 'Dabhoi', 'Savli', 'Waghodia', 'Sinor', 'Shinor'] },
  { district: 'Valsad', cities: ['Valsad', 'Vapi', 'Dharampur', 'Umbergaon', 'Pardi', 'Kaprada'] },
];

// Flat list of all cities for auto-complete
export const ALL_CITIES = GUJARAT_DISTRICTS.flatMap(d => d.cities);

// District lookup from city
export const getDistrictForCity = (city) => {
  const found = GUJARAT_DISTRICTS.find(d => d.cities.includes(city));
  return found ? found.district : null;
};

// All districts
export const ALL_DISTRICTS = GUJARAT_DISTRICTS.map(d => d.district);

export default GUJARAT_DISTRICTS;
