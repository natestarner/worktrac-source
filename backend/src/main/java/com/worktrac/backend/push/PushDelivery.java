package com.worktrac.backend.push;

import org.springframework.stereotype.Component;

/**
 * One push to every phone a login has registered. The one way a login is pushed to: the invitation to
 * follow a routine and the trainer notices both send through here, and both fall back to an email.
 */
@Component
public class PushDelivery {

    private final PushSender sender;
    private final PushDeviceRepository devices;
    private final PushDeviceService deviceService;

    public PushDelivery(PushSender sender, PushDeviceRepository devices, PushDeviceService deviceService) {
        this.sender = sender;
        this.devices = devices;
        this.deviceService = deviceService;
    }

    /** Whether a push to this login has anywhere to go. Decides push or email as the work is enqueued. */
    public boolean canReach(Long userId) {
        return sender.isConfigured() && devices.existsByUserId(userId);
    }

    /**
     * Sends to every phone, forgetting the ones Apple says are gone.
     *
     * @return true when some phone accepted it; false when no phone is left to try, so email instead
     * @throws PushSender.PushException when no phone accepted it and a retry might work
     */
    public boolean send(Long userId, PushSender.PushMessage message) {
        if (!sender.isConfigured()) {
            return false;
        }
        boolean sent = false;
        RuntimeException retry = null;
        for (PushDevice device : devices.findByUserId(userId)) {
            try {
                if (sender.send(device.getToken(), message) == PushSender.Result.SENT) {
                    sent = true;
                } else {
                    deviceService.forgetDead(device.getToken());
                }
            } catch (PushSender.PushException e) {
                retry = e;
            }
        }
        if (!sent && retry != null) {
            throw retry;
        }
        return sent;
    }
}
