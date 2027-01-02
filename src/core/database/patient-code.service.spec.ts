import { IProfileRepository } from './interfaces/profile.repository.interface';
import { PatientCodeService } from './patient-code.service';
import { SequenceService } from './sequence.service';

describe('PatientCodeService', () => {
  const prefix = `BN-${new Date().getFullYear()}-`;

  function setup(counterValue: number, existingNumbers: number[]) {
    let counter = counterValue;
    const sequence = {
      generateNextSequence: jest.fn(() => Promise.resolve(++counter)),
      raiseSequenceTo: jest.fn((_key: string, value: number) => {
        counter = Math.max(counter, value);
        return Promise.resolve();
      }),
    };
    const codes = existingNumbers.map(
      (n) => `${prefix}${String(n).padStart(4, '0')}`,
    );
    const profiles = {
      patientCodeExists: (code: string) =>
        Promise.resolve(codes.includes(code)),
      findHighestPatientCodeNumber: () =>
        Promise.resolve(Math.max(0, ...existingNumbers)),
    };
    const service = new PatientCodeService(
      profiles as unknown as IProfileRepository,
      sequence as unknown as SequenceService,
    );
    return { service, sequence };
  }

  it('issues the next code of the shared counter', async () => {
    const { service, sequence } = setup(4, [1, 2, 3, 4]);

    expect(await service.generate()).toBe(`${prefix}0005`);
    expect(sequence.generateNextSequence).toHaveBeenCalledWith(prefix);
    expect(sequence.raiseSequenceTo).not.toHaveBeenCalled();
  });

  it('moves past existing codes when the counter is behind', async () => {
    const { service } = setup(0, [1, 2, 37]);

    expect(await service.generate()).toBe(`${prefix}0038`);
    expect(await service.generate()).toBe(`${prefix}0039`);
  });
});
