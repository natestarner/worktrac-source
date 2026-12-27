package com.worktrac.backend.person;

import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/people")
public class PersonController {

    private final PersonService personService;
    private final PersonRemovalService personRemovalService;
    private final CurrentUser currentUser;

    public PersonController(PersonService personService, PersonRemovalService personRemovalService,
                            CurrentUser currentUser) {
        this.personService = personService;
        this.personRemovalService = personRemovalService;
        this.currentUser = currentUser;
    }

    // Any member may ask who is in their household; the service decides who they get to SEE.
    @GetMapping
    @RequiresPermission(anyMember = true)
    public List<PersonDto> list() {
        return personService.list(currentUser.access());
    }

    @PostMapping
    @RequiresPermission(Permission.MANAGE_PEOPLE)
    public PersonDto add(@Valid @RequestBody AddPersonRequest request) {
        return personService.add(currentUser.access(), request.name(), request.color());
    }

    // Person-scoped, NOT MANAGE_PEOPLE: renaming yourself is a member's own business. Renaming
    // someone else needs WRITE_OTHER_PEOPLE, and requireWritablePerson enforces exactly that
    // distinction without this handler needing to know which case it is.
    @PatchMapping("/{personId}")
    @RequiresPermission(personScoped = true)
    public PersonDto rename(@PathVariable Long personId, @Valid @RequestBody RenamePersonRequest request) {
        return personService.rename(currentUser.access(), personId, request.name());
    }

    // Person-scoped with rename's own guard: whoever may rename a person may change their color. Its own
    // PUT rather than a field on the rename, because an older app renames with a name alone and must not
    // clear the color.
    @PutMapping("/{personId}/color")
    @RequiresPermission(personScoped = true)
    public PersonDto setColor(@PathVariable Long personId, @Valid @RequestBody PersonColorRequest request) {
        return personService.setColor(currentUser.access(), personId, request.color());
    }

    // Household-wide settings are configured for every person from one screen, so this is keyed on
    // an explicit personId rather than the active person. Same person-scoped reasoning as rename:
    // the rest timer is a training preference, and a member turning their own off mid-workout
    // must not have to ask the owner.
    @PutMapping("/{personId}/rest-timer-preference")
    @RequiresPermission(personScoped = true)
    public PersonDto setRestTimerPreference(@PathVariable Long personId,
                                            @Valid @RequestBody RestTimerPreferenceRequest request) {
        return personService.setRestTimerEnabled(currentUser.access(), personId, request.enabled());
    }

    // Person-scoped for the same reason as the rest timer above: how big a jump the +/- buttons
    // make is a training preference, and somebody adjusting their own mid-workout must not have to
    // ask the owner.
    @PutMapping("/{personId}/stepper-increments")
    @RequiresPermission(personScoped = true)
    public PersonDto setStepperIncrements(@PathVariable Long personId,
                                          @Valid @RequestBody StepperIncrementsRequest request) {
        return personService.setStepperIncrements(currentUser.access(), personId,
                request.weightIncrement(), request.durationIncrementSeconds());
    }

    // Person-scoped like the two above; the service refuses a trainer's client, whose trainer decides.
    @PutMapping("/{personId}/suggested-weights")
    @RequiresPermission(personScoped = true)
    public PersonDto setSuggestWeights(@PathVariable Long personId, @Valid @RequestBody SuggestWeightsRequest request) {
        return personService.setSuggestWeights(currentUser.access(), personId, request.enabled());
    }

    // REMOVE_PEOPLE rather than person-scoped, deliberately: this deletes that person's entire
    // training history, so it must not be reachable by a member acting on themselves. And not
    // MANAGE_PEOPLE, which a MANAGER (a trusted member) holds so they can add and rename people:
    // wiping somebody's whole history is the owner's call alone.
    @DeleteMapping("/{personId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @RequiresPermission(Permission.REMOVE_PEOPLE)
    public void remove(@PathVariable Long personId) {
        personRemovalService.remove(currentUser.access(), personId);
    }
}
