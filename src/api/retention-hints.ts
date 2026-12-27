import type { ApiError } from './errors.js';

function textDetail(err: ApiError, key: string): string | undefined {
	const value = detail(err, key);
	return typeof value === 'string' && value !== '' ? value : undefined;
}

function detail(err: ApiError, key: string): unknown {
	return typeof err.details === 'object' && err.details !== null
		? (err.details as Record<string, unknown>)[key]
		: undefined;
}

function waitText(err: ApiError): string {
	const seconds = detail(err, 'retryAfterSeconds');
	return typeof seconds === 'number' ? `Wait ${seconds} seconds` : 'Wait a short time';
}

function expiredHint(err: ApiError): string {
	const category = textDetail(err, 'category');
	const expiredAt = textDetail(err, 'expiredAt');
	const reason = textDetail(err, 'reason');
	const subject = category === undefined ? 'The data' : `The ${category} data`;
	const time = expiredAt === undefined ? '' : ` at ${expiredAt}`;
	const cause = reason === undefined ? '' : ` (reason: ${reason})`;
	return `${subject} expired${time}${cause}. Do not retry: this call cannot return it. The verdict and the score stay available: call tz_submission_get.`;
}

export function retentionHint(err: ApiError): string {
	switch (err.code) {
		case 'RETENTION_EXPIRED':
			return `Hint: ${expiredHint(err)}`;
		case 'RETENTION_UNRESOLVED':
			return `Hint: The API cannot tell now if the data is available. It is not known to be expired. ${waitText(err)}, then retry one time. If the error stays, tell the user and continue without this data.`;
		case 'RETENTION_NOT_PRODUCED':
			return 'Hint: The analysis did not produce this data. Do not retry.';
		case 'RETENTION_CONFLICT':
			return 'Hint: The retention state changed during the request. Retry one time.';
		case 'RETENTION_HANDLER_BLOCKED':
			return 'Hint: The platform is not ready to return this data. Do not retry in a loop. Tell the user to contact the administrator of the platform.';
		case 'RETENTION_HELD':
			return 'Hint: The submission is under legal hold and was not deleted. Do not retry. An administrator must release the hold first.';
		case 'STORAGE_PRESSURE':
			return `Hint: The platform storage is almost full and the analysis was not started. Do not retry in a loop. ${waitText(err)} or more before you submit again, or tell the user to contact the administrator of the platform.`;
		case 'STORAGE_UNAVAILABLE':
			return `Hint: The storage is temporarily unavailable. ${waitText(err)}, then retry one time. If the error stays, tell the user.`;
		default:
			return '';
	}
}
