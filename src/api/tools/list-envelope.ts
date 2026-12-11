export const LIST_ENVELOPE =
	'Returns the list envelope `{ items, total, page, pageSize, next }`; `next` is null on the last page.';

export const PAGE_PAGING =
	'Pass `page` (1-based) and `limit` (items per page) to read the next page; the tool does not auto-paginate.';

export const OFFSET_PAGING =
	'Uses `limit`/`skip` offset paging, not `page`. Pass `skip: N` to advance; `next` holds the path of the next page.';

export const NETWORK_BACKGROUND_NOTE =
	'The list leaves out Windows background and host application background rows; tz_network_summary counts them in `windowsBackgroundCount` and `hostAppBackgroundCount`. An empty list does not mean "no network activity": read `countsAvailable` of tz_network_summary.';
