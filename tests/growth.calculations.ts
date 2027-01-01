import test from 'node:test';
import assert from 'node:assert/strict';
import { annualProgress, reflectionPrompt } from '../src/shared/growth';

test('annual earnings use only recorded income in the goal currency and date range',()=>{
  const p=annualProgress({target:600000,currency:'INR',start_date:'2027-01-01',deadline:'2027-12-31'},[
    {kind:'income',amount:150000,currency:'INR',day:'2027-01-01'},
    {kind:'expense',amount:50000,currency:'INR',day:'2027-01-01'},
    {kind:'income',amount:900,currency:'USD',day:'2027-01-01'},
    {kind:'income',amount:500,currency:'INR',day:'2027-12-30'},
  ],'2027-01-01');
  assert.equal(p.earned,150000);assert.equal(p.remaining,450000);assert.equal(p.percent,25);
  assert.equal(p.monthly,37500);assert.equal(p.days,365);assert.equal(p.weekly,450000/(365/7));
});
test('annual averages handle partial months and expired deadlines',()=>{
  const goal={target:100,currency:'INR',start_date:'2028-02-01',deadline:'2028-02-29'};
  const p=annualProgress(goal,[],'2028-02-15');
  assert.equal(p.days,15);assert.equal(p.months,15/29);
  const expired=annualProgress(goal,[],'2028-03-01');
  assert.equal(expired.days,0);assert.equal(expired.monthly,null);
});
test('daily reflection suggestions are deterministic and rotate',()=>{
  assert.equal(reflectionPrompt('2027-01-01'),reflectionPrompt('2027-01-01'));
  assert.notEqual(reflectionPrompt('2027-01-01'),reflectionPrompt('2027-01-02'));
});
