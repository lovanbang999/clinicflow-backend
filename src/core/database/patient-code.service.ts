import { Inject, Injectable } from '@nestjs/common';
import { formatSequenceCode } from 'src/common/utils/code.util';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from './interfaces/profile.repository.interface';
import { SequenceService } from './sequence.service';

/** The only place that issues `BN-YYYY-NNNN` codes, so they share one counter. */
@Injectable()
export class PatientCodeService {
  constructor(
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    private readonly sequenceService: SequenceService,
  ) {}

  async generate(): Promise<string> {
    const prefix = `BN-${new Date().getFullYear()}-`;
    const code = await this.nextCode(prefix);
    if (!(await this.profileRepository.patientCodeExists(code))) return code;

    // The counter can be behind codes issued by the seed or by the former
    // second counter: move it past the highest one in use.
    const highest =
      await this.profileRepository.findHighestPatientCodeNumber(prefix);
    await this.sequenceService.raiseSequenceTo(prefix, highest);
    return this.nextCode(prefix);
  }

  private async nextCode(prefix: string): Promise<string> {
    const sequence = await this.sequenceService.generateNextSequence(prefix);
    return formatSequenceCode(prefix, sequence);
  }
}
