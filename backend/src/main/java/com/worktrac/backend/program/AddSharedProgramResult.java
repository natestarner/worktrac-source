package com.worktrac.backend.program;

/** @param alreadyHad they had this program already, and this is it */
public record AddSharedProgramResult(ProgramDto program, boolean alreadyHad) {
}
