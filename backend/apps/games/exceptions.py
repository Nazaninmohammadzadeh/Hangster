"""Game rule violations. Views turn them into API errors with `status` and a stable `code`."""


class GameRuleError(Exception):
    status = 409
    code = "game_conflict"
    message = "This isn't possible in the game right now."

    def __init__(self) -> None:
        super().__init__(self.message)


class NotSoloPlayable(GameRuleError):
    status = 400
    code = "not_solo_playable"
    message = "This game mode needs a group of players."


class QuizNotPlayable(GameRuleError):
    code = "quiz_not_playable"
    message = "This quiz has no questions to play."


class NotCurrentQuestion(GameRuleError):
    code = "not_current_question"
    message = "This question is not the current one."


class AlreadyAnswered(GameRuleError):
    code = "already_answered"
    message = "You already answered this question."


class TooLate(GameRuleError):
    code = "too_late"
    message = "Time is up for this question."


class InvalidOption(GameRuleError):
    status = 400
    code = "invalid_option"
    message = "That option doesn't belong to this question."


class GameOver(GameRuleError):
    code = "game_over"
    message = "This game has ended."
