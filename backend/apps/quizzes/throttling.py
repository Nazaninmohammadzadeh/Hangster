"""Rate limits for catalog endpoints (rates: REST_FRAMEWORK DEFAULT_THROTTLE_RATES)."""

from apps.core.api import ScopedThrottle


class CatalogSearchThrottle(ScopedThrottle):
    """Search runs substring matches over the catalog; keep scrapers from hammering it."""

    scope = "catalog_search"
