// A following phone's one control, asked the same way from the player and the playing bar's tray.
export default function askToLeave(openConfirm, play) {
  openConfirm('You’ll go to your own review. You can come back to the routine before you save.', play.leave, {
    title: `Leave ${play.run?.routineName ?? 'this routine'}?`,
    confirmLabel: 'Leave',
  });
}
