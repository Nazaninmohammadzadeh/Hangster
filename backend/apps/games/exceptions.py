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


class NotLivePlayable(GameRuleError):
    status = 400
    code = "not_live_playable"
    message = "This game mode can't be played in a live room yet."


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


class NotAllowedInThisGame(GameRuleError):
    code = "not_allowed_in_this_game"
    message = "This action isn't available in this kind of game."


class RoomNotFound(GameRuleError):
    status = 404
    code = "room_not_found"
    message = "No open room uses this code."


class RoomFull(GameRuleError):
    code = "room_full"
    message = "This room is full."


class GameAlreadyStarted(GameRuleError):
    code = "game_already_started"
    message = "This game has already started."


class NicknameTaken(GameRuleError):
    code = "nickname_taken"
    message = "Someone in this room already uses this name."


class NotHost(GameRuleError):
    status = 403
    code = "not_host"
    message = "Only the host can do this."


class NotEnoughPlayers(GameRuleError):
    code = "not_enough_players"
    message = "More players need to join first."


class NotAPlayer(GameRuleError):
    status = 403
    code = "not_a_player"
    message = "Only players in the room can answer."
