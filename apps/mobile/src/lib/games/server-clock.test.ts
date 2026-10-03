import { createServerClock } from './server-clock';

describe('createServerClock', () => {
  it('uses the device clock until it has a sample', () => {
    const clock = createServerClock(() => 1_000);

    expect(clock.now()).toBe(1_000);
    expect(clock.offsetMs()).toBeNull();
  });

  it('estimates the offset from the middle of the round trip', () => {
    let device = 10_000;
    const clock = createServerClock(() => device);

    // Sent at 10 000, received at 10 200: the server stamped 15 100 half-way (10 100).
    clock.observe(new Date(15_100).toISOString(), 10_000, 10_200);
    device = 20_000;

    expect(clock.offsetMs()).toBe(5_000);
    expect(clock.now()).toBe(25_000);
  });

  it('trusts the sample with the shortest round trip', () => {
    const clock = createServerClock(() => 0);

    clock.observe(new Date(2_000).toISOString(), 0, 2_000); // slow: offset 1 000 ± 1 000
    clock.observe(new Date(3_050).toISOString(), 3_000, 3_100); // fast: offset 0 ± 50

    expect(clock.offsetMs()).toBe(0);
  });

  it('ignores unusable samples', () => {
    const clock = createServerClock(() => 0);

    clock.observe('not a date', 0, 10);
    clock.observe(new Date(5_000).toISOString(), 100, 50);

    expect(clock.offsetMs()).toBeNull();
  });
});
