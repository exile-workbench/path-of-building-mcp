// The login window's door (S16 R50, R54): the query mark and the address the Configure page and the overlay's main agree on, and the event main fires on the page once a session was saved. None carries a value.

/** The Configure page's query member (`login=1`) that says this overlay can open the login window. */
export const SESSION_LOGIN_QUERY = 'login';

/** The address the page hands `window.open`; the Configure window's handler answers it, nothing serves it. */
export const SESSION_LOGIN_PATH = '/hub/session-login';

/** Fired on the page's `window` by the overlay's main after `POST /trade/session` answered Ok. */
export const SESSION_SAVED_EVENT = 'ew-session-saved';
