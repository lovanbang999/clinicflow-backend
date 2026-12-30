import { closeProblem } from './incidents.service';

const mild = {
  level: 'C',
  calledAt: null,
  cause: 'Wrong label',
  prevention: 'Two people check',
  responsibleId: 'u1',
  dueOn: new Date(),
  sentOn: null,
};

describe('Closing an incident', () => {
  it.each([
    [{}, null],
    [{ cause: ' ab ' }, 'INCIDENT.CAUSE_NEEDED'],
    [{ prevention: null }, 'INCIDENT.PREVENTION_NEEDED'],
    [{ responsibleId: null }, 'INCIDENT.RESPONSIBLE_NEEDED'],
    [{ dueOn: null }, 'INCIDENT.RESPONSIBLE_NEEDED'],
    [{ level: 'G' }, 'INCIDENT.CALL_FIRST'],
    [{ level: 'G', calledAt: new Date() }, 'INCIDENT.SEND_FIRST'],
    [{ level: 'G', calledAt: new Date(), sentOn: new Date() }, null],
  ])('with %j: %s', (values, problem) => {
    expect(closeProblem({ ...mild, ...values })).toBe(problem);
  });
});
