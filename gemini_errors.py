"""
gemini_errors.py
Tells a passing Gemini hiccup (retry) apart from an account problem such as
no credit, a bad key or a retired model (stop, because retrying cannot help).
"""

from google.genai import errors

RETRYABLE_CLIENT_CODES = {408, 429}


def is_account_problem(exc: BaseException) -> bool:
    """True for no credit, bad key, no permission or a model that no longer exists."""
    return isinstance(exc, errors.APIError) and exc.code in {401, 402, 403, 404}


def should_retry(exc: BaseException) -> bool:
    if isinstance(exc, errors.ClientError):
        return exc.code in RETRYABLE_CLIENT_CODES
    return isinstance(exc, Exception)
