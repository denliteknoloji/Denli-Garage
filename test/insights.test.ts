import assert from 'node:assert';
import { monthlyTotals, categoryTotals, costPerKm, fuelConsumption, planStatus, flipSummary, addMonths } from '../src/lib/insights';
const ex = (o: any) => ({ id: Math.random()+'', vehicleId: 'v', note: '', odometer: null, ...o });
const E = [ex({category:'Yakıt',amount:1000,date:'2026-11-05',odometer:1000,liters:40}), ex({category:'Yakıt',amount:900,date:'2026-11-20',odometer:1500,liters:30}), ex({category:'Bakım',amount:3000,date:'2026-09-01'})];
const m = monthlyTotals(E as any, 3, '2026-11-30');
assert.deepStrictEqual(m.map(x=>x.key), ['2026-09','2026-10','2026-11']);
assert.deepStrictEqual(m.map(x=>x.total), [3000,0,1900]);
assert.strictEqual(categoryTotals(E as any)[0].category, 'Bakım');
assert.strictEqual(fuelConsumption(E as any), 6); // 30L/500km*100
assert.strictEqual(costPerKm(E as any, 2000), 4900/1000);
assert.strictEqual(addMonths('2026-01-31', 1), '2026-02-28');
const st = planStatus({id:'p',vehicleId:'v',title:'x',everyKm:10000,everyMonths:null,lastKm:1000,lastDate:null}, 10500);
assert.strictEqual(st.kmLeft, 500); assert.strictEqual(st.level, 'soon');
assert.strictEqual(planStatus({id:'p',vehicleId:'v',title:'x',everyKm:10000,everyMonths:null,lastKm:1000,lastDate:null}, 12000).level, 'due');
const f = flipSummary({id:'v',purchasePrice:100000,purchaseDate:'2026-10-01',salePrice:110000,soldDate:'2026-11-30'} as any, E as any, '2026-12-01')!;
assert.strictEqual(f.costs, 1900); assert.strictEqual(f.profit, 8100); assert.strictEqual(f.days, 60);
console.log('insights ok');
