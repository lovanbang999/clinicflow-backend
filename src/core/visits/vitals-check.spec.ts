import { needsWeight, readPressure, unusualVitals } from './vitals-check';

const ADULT = 40 * 12;

describe('Vital signs', () => {
  it('finds nothing unusual in normal values', () => {
    expect(
      unusualVitals(
        {
          systolic: 120,
          diastolic: 80,
          heartRate: 72,
          temperature: 36.8,
          spO2: 98,
        },
        ADULT,
      ),
    ).toEqual([]);
  });

  it('names each value to look at again', () => {
    expect(
      unusualVitals({ systolic: 182, diastolic: 80, spO2: 91 }, ADULT),
    ).toEqual(['systolic', 'spO2']);
  });

  it('does not hold a child to the limits of an adult', () => {
    const child = { systolic: 85, heartRate: 130, temperature: 38.5 };
    expect(unusualVitals(child, 24)).toEqual(['temperature']);
    expect(unusualVitals(child, null)).toHaveLength(3);
  });

  it('asks for the weight of a young child only', () => {
    expect(needsWeight(30)).toBe(true);
    expect(needsWeight(ADULT)).toBe(false);
    expect(needsWeight(null)).toBe(false);
  });

  it('reads a pressure written as one text', () => {
    expect(readPressure('120/80')).toEqual({ systolic: 120, diastolic: 80 });
    expect(readPressure('cao')).toBeNull();
    expect(readPressure(undefined)).toBeNull();
  });
});
