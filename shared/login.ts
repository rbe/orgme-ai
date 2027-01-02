/** Why a service that runs alone with the login service of rbe/orgme-login refuses its page. */
export const LOGIN_ERROR_CODES = ["signed-out", "login-service-silent"] as const;

export type LoginErrorCode = (typeof LOGIN_ERROR_CODES)[number];

/** The name of the meta element in which the server tells its page where the owner signs out. */
export const LOGIN_ADDRESS_NAME = "login-service";
