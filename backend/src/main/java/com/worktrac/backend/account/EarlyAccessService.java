package com.worktrac.backend.account;

import com.worktrac.backend.common.NotFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The one writer of a household's early-access switches (V137). The admin portal calls it, and so
 * does the profile-gated e2e test support, so a spec exercises exactly the write the portal makes.
 *
 * <p>Nothing to invalidate: {@code AccountAccess} doesn't carry these, and every reader asks the
 * account row (or the app's next /me) afresh.
 */
@Service
public class EarlyAccessService {

    private static final Logger log = LoggerFactory.getLogger(EarlyAccessService.class);

    private final AccountRepository accountRepository;

    public EarlyAccessService(AccountRepository accountRepository) {
        this.accountRepository = accountRepository;
    }

    /**
     * Switches one feature on or off for one household. An unknown feature key or household is a 404,
     * like every other admin lookup. Logged with who did it: this changes what a household sees.
     */
    @Transactional
    public void set(Long accountId, String featureKey, boolean on, String actor) {
        EarlyAccessFeature feature = EarlyAccessFeature.fromKey(featureKey)
                .orElseThrow(() -> new NotFoundException("No early-access feature named " + featureKey + "."));
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new NotFoundException("No household with that id."));
        account.setEarlyAccess(feature, on);
        log.info("Early access {} {} for account {} by {}", feature.key(), on ? "on" : "off", accountId, actor);
    }
}
