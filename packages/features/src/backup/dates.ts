/** How backup times are shown: date and time, in the person's locale. */
export const backupDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
