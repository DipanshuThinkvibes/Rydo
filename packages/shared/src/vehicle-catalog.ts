/**
 * Makes and models for the vehicle picklists (cars and bikes sold in India). Not exhaustive: the form also has
 * "Other" for anything missing, and the API accepts any make and model, so a rare vehicle can still be registered.
 */
export interface VehicleMake {
  make: string;
  models: string[];
}

export const CAR_MAKES: VehicleMake[] = [
  { make: 'Maruti Suzuki', models: ['Alto K10', 'S-Presso', 'Celerio', 'Wagon R', 'Swift', 'Dzire', 'Baleno', 'Ignis', 'Fronx', 'Brezza', 'Ertiga', 'XL6', 'Ciaz', 'Grand Vitara', 'Jimny', 'Invicto', 'Eeco'] },
  { make: 'Hyundai', models: ['Grand i10 Nios', 'i20', 'Aura', 'Exter', 'Venue', 'Verna', 'Creta', 'Alcazar', 'Tucson', 'Ioniq 5'] },
  { make: 'Tata', models: ['Tiago', 'Tigor', 'Altroz', 'Punch', 'Nexon', 'Curvv', 'Harrier', 'Safari', 'Tiago EV', 'Punch EV', 'Nexon EV'] },
  { make: 'Mahindra', models: ['Bolero', 'Bolero Neo', 'XUV 3XO', 'XUV400', 'Thar', 'Thar Roxx', 'Scorpio N', 'Scorpio Classic', 'XUV700', 'BE 6', 'XEV 9e', 'Marazzo'] },
  { make: 'Kia', models: ['Sonet', 'Seltos', 'Carens', 'Syros', 'Carnival', 'EV6'] },
  { make: 'Toyota', models: ['Glanza', 'Urban Cruiser Taisor', 'Rumion', 'Urban Cruiser Hyryder', 'Innova Crysta', 'Innova Hycross', 'Fortuner', 'Camry', 'Hilux'] },
  { make: 'Honda', models: ['Amaze', 'City', 'City Hybrid', 'Elevate'] },
  { make: 'MG', models: ['Comet EV', 'Astor', 'Hector', 'Hector Plus', 'ZS EV', 'Windsor EV', 'Gloster'] },
  { make: 'Renault', models: ['Kwid', 'Triber', 'Kiger'] },
  { make: 'Nissan', models: ['Magnite'] },
  { make: 'Skoda', models: ['Kylaq', 'Kushaq', 'Slavia', 'Kodiaq', 'Superb'] },
  { make: 'Volkswagen', models: ['Virtus', 'Taigun', 'Tiguan'] },
  { make: 'Citroen', models: ['C3', 'eC3', 'C3 Aircross', 'Basalt', 'C5 Aircross'] },
  { make: 'Jeep', models: ['Compass', 'Meridian', 'Wrangler'] },
  { make: 'BYD', models: ['Atto 3', 'Seal', 'eMAX 7'] },
  { make: 'Mercedes-Benz', models: ['A-Class', 'C-Class', 'E-Class', 'GLA', 'GLC', 'GLE'] },
  { make: 'BMW', models: ['2 Series', '3 Series', '5 Series', 'X1', 'X3', 'X5', 'iX1'] },
  { make: 'Audi', models: ['A4', 'A6', 'Q3', 'Q5', 'Q7'] },
  { make: 'Volvo', models: ['XC40', 'XC60', 'XC90', 'C40 Recharge'] },
];

export const BIKE_MAKES: VehicleMake[] = [
  { make: 'Hero', models: ['Splendor Plus', 'HF Deluxe', 'Passion Plus', 'Glamour', 'Super Splendor', 'Xtreme 125R', 'Xtreme 160R', 'Xpulse 200', 'Destini 125', 'Pleasure Plus', 'Xoom', 'Vida V1'] },
  { make: 'Honda', models: ['Shine', 'SP 125', 'Unicorn', 'Hornet 2.0', 'CB350', 'Activa', 'Activa 125', 'Dio', 'Dio 125', 'Activa e'] },
  { make: 'Bajaj', models: ['Platina', 'CT 110X', 'Pulsar 125', 'Pulsar 150', 'Pulsar NS200', 'Pulsar N160', 'Avenger', 'Dominar 400', 'Freedom 125', 'Chetak'] },
  { make: 'TVS', models: ['Sport', 'Radeon', 'Star City Plus', 'Raider 125', 'Apache RTR 160', 'Apache RTR 200', 'Ronin', 'Jupiter', 'Ntorq 125', 'Scooty Pep Plus', 'iQube'] },
  { make: 'Royal Enfield', models: ['Hunter 350', 'Classic 350', 'Bullet 350', 'Meteor 350', 'Himalayan 450', 'Guerrilla 450', 'Interceptor 650', 'Continental GT 650'] },
  { make: 'Yamaha', models: ['FZ-S', 'FZ-X', 'MT-15', 'R15', 'Fascino 125', 'Ray ZR 125', 'Aerox 155'] },
  { make: 'Suzuki', models: ['Access 125', 'Burgman Street', 'Avenis', 'Gixxer', 'Gixxer SF', 'V-Strom SX'] },
  { make: 'KTM', models: ['125 Duke', '200 Duke', '250 Duke', '390 Duke', 'RC 200', 'RC 390', '390 Adventure'] },
  { make: 'Jawa', models: ['Jawa 42', 'Jawa 350', 'Perak'] },
  { make: 'Yezdi', models: ['Roadster', 'Scrambler', 'Adventure'] },
  { make: 'Ola Electric', models: ['S1 X', 'S1 Air', 'S1 Pro', 'Roadster'] },
  { make: 'Ather', models: ['450S', '450X', '450 Apex', 'Rizta'] },
  { make: 'Revolt', models: ['RV400', 'RV1'] },
  { make: 'Ultraviolette', models: ['F77'] },
];

/** The makes to offer for a vehicle type. */
export const makesFor = (type: 'CAR' | 'BIKE') => (type === 'BIKE' ? BIKE_MAKES : CAR_MAKES);
/** The models of one make (empty when the make is not in the list). */
export const modelsFor = (type: 'CAR' | 'BIKE', make: string) => makesFor(type).find((m) => m.make === make)?.models ?? [];
