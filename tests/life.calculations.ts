import test from 'node:test';
import assert from 'node:assert/strict';
import { clampProgress, measuredStreaks, shiftDay, sleepHours, weekStart } from '../src/shared/life';
import { habitCompletedOn, habitDueOn, habitProgress, moneyRows, moneyTotals } from '../src/life/types';
import { balanceSeries, savingsSeries } from '../src/life/Trends';
import { csvCell } from '../server/lib/lifeExport';

test('calendar, sleep and progress calculations',()=>{
  assert.equal(shiftDay('2028-02-28',1),'2028-02-29');
  assert.equal(weekStart('2027-01-03'),'2026-12-28');
  assert.equal(sleepHours('23:30','07:00'),7.5);
  assert.equal(clampProgress(2500,2000),100);
  assert.deepEqual(measuredStreaks({'2027-01-04':1,'2027-01-05':1,'2027-01-11':1},2,true,'2027-01-12'),{current:1,best:1});
  assert.deepEqual(measuredStreaks({'2027-01-04':2,'2027-01-11':2},2,true,'2027-01-12'),{current:2,best:2});
});
test('weekly habits count completion once and honor scheduled days',()=>{
  const habit={target_period:'weekly',target_amount:3,schedule_days:[0,1,2,3,4],start_date:'2027-01-04',amounts:{'2027-01-04':2,'2027-01-05':1,'2027-01-06':1}};
  assert.equal(habitProgress(habit,'2027-01-06'),4);
  assert.equal(habitCompletedOn(habit,'2027-01-05'),true);
  assert.equal(habitCompletedOn(habit,'2027-01-06'),false);
  assert.equal(habitDueOn(habit,'2027-01-05'),true);
  assert.equal(habitDueOn(habit,'2027-01-08'),false);
  const missed={...habit,amounts:{}};
  assert.equal(habitDueOn(missed,'2027-01-07'),false);
  assert.equal(habitDueOn(missed,'2027-01-08'),true);
});
test('money reports separate currencies and preserve prior balances',()=>{
  const rows=[
    {kind:'income',amount:1000,currency:'INR',day:'2027-01-01'},
    {kind:'expense',amount:200,currency:'INR',day:'2027-01-03'},
    {kind:'income',amount:50,currency:'USD',day:'2027-01-03'}
  ];
  assert.deepEqual(moneyTotals(rows,'INR'),{income:1000,expense:200,balance:800});
  assert.deepEqual(balanceSeries(rows,'2027-01-02','2027-01-04','INR').values,[1000,800,800]);
  assert.deepEqual(savingsSeries([
    {savings_id:'a',saved:100,currency:'INR',recorded_at:'2027-01-01T00:00:00Z'},
    {savings_id:'a',saved:150,currency:'INR',recorded_at:'2027-01-03T00:00:00Z'}
  ],'2027-01-02','2027-01-04','INR').values,[100,150,150]);
  assert.equal(moneyRows({money:[],legacyMoney:[{status:'Pending'},{status:'Verified',day:'2027-01-01'}]} as never).length,1);
});
test('CSV exports neutralize spreadsheet formulas',()=>{
  assert.equal(csvCell('=1+1'),'"\'=1+1"');
  assert.equal(csvCell('a "quote"'),'"a ""quote"""');
});
