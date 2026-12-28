package com.worktrac.backend.account;

import com.worktrac.backend.common.NotFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The one writer of a household's sharing switch (V231), from the admin portal. Off, its links, its place in Explore
 * and the updates it offers all go at once ({@code RoutineLinks#canUseHuddle}), and it can't share again
 * ({@code RoutineService#mayShare}). Nothing is deleted, so switching it back on brings every link back.
 */
@Service
public class SharingSwitchService {

    /** What somebody who shares hears while it is off. */
    public static final String SWITCHED_OFF = "Sharing is turned off for your account. Write to support@huddle.fitness and we'll help.";

    private static final Logger log = LoggerFactory.getLogger(SharingSwitchService.class);

    private final AccountRepository accountRepository;

    public SharingSwitchService(AccountRepository accountRepository) {
        this.accountRepository = accountRepository;
    }

    @Transactional
    public void set(Long accountId, boolean off, String actor) {
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new NotFoundException("No household with that id."));
        account.setSharingOff(off);
        log.info("Sharing {} for account {} by {}", off ? "off" : "on", accountId, actor);
    }
}
