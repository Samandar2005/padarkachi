import { WindowCounter, type RateLimited } from "./rate-limit";

const WINDOW = 15 * 60 * 1000;
const MAX_PER_IP = 20;
const MAX_PER_IP_AND_LOGIN = 5;
/** Failures for one login, from all addresses, that mean it is under attack. */
const ATTACK_THRESHOLD = 30;
const MAX_PER_IP_AND_LOGIN_UNDER_ATTACK = 2;

/**
 * Limits password guessing. Every attempt is counted before the password is
 * checked, so parallel attempts cannot slip through; a success is taken back.
 *
 * A login is never blocked for everyone, because then anybody could lock the
 * owner out by failing on purpose. When many addresses attack one login, each
 * address gets fewer attempts instead, and a new address still gets some.
 */
export class LoginThrottle {
  readonly #byIp = new WindowCounter(WINDOW);
  readonly #byIpAndLogin = new WindowCounter(WINDOW);
  readonly #byLogin = new WindowCounter(WINDOW);

  attempt(
    ip: string,
    login: string,
    now: Date,
  ): { blocked: RateLimited } | { blocked: null; succeeded: () => void } {
    const time = now.getTime();
    const limited = (counter: WindowCounter, key: string) => ({
      blocked: {
        code: "rate_limited",
        retryAfterSeconds: counter.retryAfterSeconds(key, time),
      } as const,
    });

    if (this.#byIp.add(ip, time) > MAX_PER_IP) return limited(this.#byIp, ip);

    const pair = `${ip} ${login}`;
    const pairAttempts = this.#byIpAndLogin.add(pair, time);
    if (pairAttempts > MAX_PER_IP_AND_LOGIN) {
      return limited(this.#byIpAndLogin, pair);
    }
    const underAttack = this.#byLogin.add(login, time) > ATTACK_THRESHOLD;
    if (underAttack && pairAttempts > MAX_PER_IP_AND_LOGIN_UNDER_ATTACK) {
      return limited(this.#byIpAndLogin, pair);
    }

    return {
      blocked: null,
      succeeded: () => {
        this.#byIp.undo(ip);
        this.#byIpAndLogin.undo(pair);
        this.#byLogin.undo(login);
      },
    };
  }
}
